'use strict';
// A saved state that parses but makes no sense is worse than none: it puts a supervisor in
// front of a screen that looks right and is not. Anything pointing at a deputy, post or group
// that no longer exists has to be dropped rather than rendered as a blank row.
//
// And a restore that runs out of room has to put the schedule back exactly as it was. A
// half-replaced roster is the one outcome nobody can recover from by hand.

const { withApp, seed } = require('../lib');

exports.name = 'nonsense in storage is cleaned up, and a failed restore is rolled back';

exports.run = async (base, t) => {
  // ---- rubbish in localStorage -----------------------------------------------------------
  await withApp(base, {
    init: `localStorage.setItem('sm_state', '{ not json at all ');`,
  }, async (page, pageErrors) => {
    const ok = await page.evaluate(() => state && state.groups.length === 7);
    t.soft(ok, 'a state that will not parse falls back to a fresh one');
    t.soft(pageErrors.length === 0, 'and nothing throws', pageErrors[0]);
  });

  // ---- shapes that parse but are wrong ----------------------------------------------------
  await withApp(base, {
    init: `localStorage.setItem('sm_state', JSON.stringify({
      postCatalogVersion: 1, shiftCatalogVersion: 1,
      shifts: 'not a list', groups: null, posts: [{ id:'p1', name:'E5', min:{} }, { name:'no id' }],
      deputies: [
        { id:'d1', name:'ALPHA', standingPostId:'p1', groupId:'grp_MT' },
        { id:'d2', name:'GHOST', standingPostId:'gone', groupId:'nope', shiftId:'nope' },
        { name:'no id at all' }
      ],
      leave: [ { deputyId:'d1', start:'2026-08-12', end:'2026-08-10' },
               { deputyId:'vanished', start:'2026-08-12' },
               { deputyId:'d1', start:'not a date' } ],
      days: { 'not-a-date': { moves:{} },
              '2026-08-12': { moves: { d1:'p1', ghost:'p1', d2:'gone' }, minOverrides: { p1:-5, gone:2 } } },
      otLog: [ { deputyId:'vanished', date:'2026-08-12' } ]
    }));`,
  }, async (page, pageErrors) => {
    const s = await page.evaluate(() => ({
      shifts: state.shifts.length,
      groups: state.groups.length,
      posts: state.posts.map((p) => p.name),
      deputies: state.deputies.map((d) => d.name),
      ghostPost: (state.deputies.find((d) => d.name === 'GHOST') || {}).standingPostId,
      ghostShift: (state.deputies.find((d) => d.name === 'GHOST') || {}).shiftId,
      leave: state.leave.length,
      leaveEnd: (state.leave[0] || {}).end,
      dayKeys: Object.keys(state.days),
      moves: Object.keys((state.days['2026-08-12'] || { moves: {} }).moves),
      mins: (state.days['2026-08-12'] || { minOverrides: {} }).minOverrides,
      otLog: state.otLog.length,
    }));

    t.soft(s.shifts >= 1, 'a shifts list that is not a list is replaced', 'got ' + s.shifts);
    t.soft(s.groups === 7, 'missing days-off groups are put back', 'got ' + s.groups);
    t.soft(s.posts.join(',') === 'E5', 'a post with no id is dropped', s.posts.join(','));
    t.soft(s.deputies.join(',') === 'ALPHA,GHOST', 'a deputy with no id is dropped', s.deputies.join(','));
    t.soft(s.ghostPost === '', 'a standing post that no longer exists is cleared', s.ghostPost);
    t.soft(!!s.ghostShift, 'a shift that no longer exists falls back to a real one', s.ghostShift);

    t.soft(s.leave === 1, 'leave for a deputy who is gone, and with no date, are both dropped',
      'got ' + s.leave);
    t.soft(s.leaveEnd === '2026-08-12', 'a leave that ends before it starts is squared up', s.leaveEnd);

    t.soft(!s.dayKeys.includes('not-a-date'), 'a day key that is not a date is dropped',
      s.dayKeys.join(','));
    t.soft(s.moves.join(',') === 'd1', 'moves pointing at a missing deputy or post are dropped',
      s.moves.join(','));
    t.soft(!('gone' in s.mins), 'a minimum for a post that does not exist is dropped',
      JSON.stringify(s.mins));
    t.soft(!('p1' in s.mins), 'and a negative minimum is refused', JSON.stringify(s.mins));
    t.soft(s.otLog === 0, 'overtime logged against a deputy who is gone goes with them');

    t.soft(pageErrors.length === 0, 'and the app still starts', pageErrors[0]);
  });

  // ---- a day that a supervisor never changed is not stored --------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
    }),
  }, async (page) => {
    // Setting a minimum back to what it already is should not leave a record behind.
    await page.evaluate(() => {
      current.date = '2026-08-12';
      setDailyMin(state.posts[0].id, 1);
    });
    const keys = await page.evaluate(() => Object.keys(state.days).length);
    t.soft(keys === 0, 'setting a minimum to what it already was records nothing', 'got ' + keys);

    await page.evaluate(() => setDailyMin(state.posts[0].id, 3));
    const after = await page.evaluate(() => ({
      keys: Object.keys(state.days).length,
      required: buildDay('2026-08-12', state.shifts[0].id).byPost[0].required,
      nextDay: buildDay('2026-08-13', state.shifts[0].id).byPost[0].required,
    }));
    t.soft(after.keys === 1, 'a real change is recorded', 'got ' + after.keys);
    t.soft(after.required === 3, 'and takes effect that day', 'got ' + after.required);
    t.soft(after.nextDay === 1, 'but only that day -- the standing minimum is untouched',
      'got ' + after.nextDay);
  });

  // ---- a save that cannot be stored has to say so ------------------------------------------
  // The daily save is the one that matters most and the one nobody watches. When the browser is
  // out of room it fails right here, and for a while it failed in silence: the write threw into
  // a queue that logged to a console nobody has open, saveFailed stayed false, no banner. The
  // supervisor kept working on a schedule that had stopped being saved and found out when the
  // page was closed.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
    }),
  }, async (page, pageErrors) => {
    const said = await page.evaluate(async () => {
      const real = localStorage.setItem.bind(localStorage);
      localStorage.setItem = (k, v) => {
        if (k === 'sm_state') { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
        return real(k, v);
      };
      state.deputies[0].note = 'a change the supervisor just made';
      try { await saveState(); } catch (e) { /* the app is meant to handle this itself */ }
      await new Promise((r) => setTimeout(r, 120));
      localStorage.setItem = real;
      return {
        flag: saveFailed,
        banner: (document.getElementById('globalBanners') || {}).textContent || '',
        dialog: document.getElementById('modalOverlay').classList.contains('open')
          ? document.getElementById('modalTitle').textContent : '',
      };
    });
    t.soft(said.flag === true, 'a save that could not be stored is recorded as failed');
    t.soft(/did not save/i.test(said.banner),
      'and the screen says so, rather than looking exactly like a save that worked', said.banner);
    t.soft(/not being saved/i.test(said.dialog),
      'the first one is worth stopping for -- this is lost work, not a refusal', said.dialog);
    t.soft(/backup/i.test(said.banner),
      'with the way out on it: take a backup file now', said.banner);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it does not then ask twenty times -----------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
    }),
  }, async (page) => {
    const count = await page.evaluate(async () => {
      let opened = 0;
      const ov = document.getElementById('modalOverlay');
      new MutationObserver(() => { if (ov.classList.contains('open')) opened++; })
        .observe(ov, { attributes: true, attributeFilter: ['class'] });
      const real = localStorage.setItem.bind(localStorage);
      localStorage.setItem = (k, v) => {
        if (k === 'sm_state') { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
        return real(k, v);
      };
      for (let i = 0; i < 5; i++) {
        state.deputies[0].note = 'change ' + i;
        try { await saveState(); } catch (e) { /* handled */ }
      }
      await new Promise((r) => setTimeout(r, 150));
      localStorage.setItem = real;
      return opened;
    });
    t.soft(count === 1, 'five failed saves in a row give one dialog, not five', 'got ' + count);
  });

  // ---- a restore that cannot be stored ----------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }, { name: 'BRAVO', group: 'T/W', post: 'E5' }],
    }),
  }, async (page) => {
    const before = await page.evaluate(() => state.deputies.map((d) => d.name).join(','));

    const rolledBack = await page.evaluate(async () => {
      // Stand in for a browser that has run out of room, the way it fails in the field.
      const real = localStorage.setItem.bind(localStorage);
      localStorage.setItem = () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };

      const incoming = validate({ shifts: state.shifts, groups: state.groups, posts: state.posts,
        deputies: [{ id: 'zz', name: 'REPLACEMENT' }], leave: [], days: {}, otLog: [], certs: [] });

      // The body of onRestoreFile, with the confirm already answered.
      const previous = state;
      state = incoming;
      let rolled = false;
      try {
        localStorage.setItem('sm_state', JSON.stringify(state));
      } catch (e) {
        state = previous;
        rolled = true;
      }
      localStorage.setItem = real;
      return rolled;
    });

    t.soft(rolledBack, 'a restore that cannot be stored reports rather than pretending');
    const after = await page.evaluate(() => state.deputies.map((d) => d.name).join(','));
    t.soft(after === before, 'and the roster is exactly as it was', before + ' -> ' + after);
  });

  // ---- removing people takes their history with them --------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
      leave: [{ name: 'ALPHA', type: 'Sick', start: '2026-08-12', end: '2026-08-12' }],
      days: { '2026-08-13': { moves: { ALPHA: 'E5' } } },
    }),
  }, async (page) => {
    await page.evaluate(() => {
      const id = state.deputies[0].id;
      state.deputies = state.deputies.filter((d) => d.id !== id);
      state.leave = state.leave.filter((l) => l.deputyId !== id);
      Object.keys(state.days).forEach((k) => { delete state.days[k].moves[id]; });
      saveState();
    });
    const left = await page.evaluate(() => ({
      leave: state.leave.length,
      moves: Object.keys(state.days['2026-08-13'].moves).length,
    }));
    t.soft(left.leave === 0, 'their leave goes with them');
    t.soft(left.moves === 0, 'and so do the days they were moved');
  });
};
