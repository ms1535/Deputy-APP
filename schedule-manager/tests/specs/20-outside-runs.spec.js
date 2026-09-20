'use strict';
// A deputy out of the building at a time -- court, a hospital, a prison transport. The
// supervisor is told at 5am and roll call is at 6, and in between it lives in their head.
// Forgetting it means a deputy misses a court run, which is the kind of thing that gets noticed
// by people who do not work here.
//
// It rides alongside the post rather than replacing it, the same way part-day leave does: the
// deputy still holds their post, so the board must not start reporting a gap because somebody is
// out for an hour. And like a move, it is for one day -- a standing weekly commitment is a cover
// day on the roster, not something retyped every morning.

const { withApp, seed, dayOf } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 2 }, { name: 'Booking', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'E5', certified: true },
    { name: 'BRAVO', group: 'M/T', post: 'E5' },              // not cleared to go out
    { name: 'CHARLIE', group: 'M/T', post: 'Booking', certified: true },
  ],
});

// Fills in the dialog the way a supervisor does and presses Save.
const setDue = async (page, name, time, place, note) => {
  await page.evaluate((n) => {
    askDueAt(state.deputies.find((d) => d.name === n).id);
  }, name);
  await page.waitForFunction(() => document.activeElement.id === 'dueTime');
  await page.evaluate(([t, p, nt]) => {
    document.getElementById('dueTime').value = t;
    document.getElementById('duePlace').value = p;
    document.getElementById('dueNote').value = nt || '';
    document.querySelector('#modalActions [data-modal-primary]').click();
  }, [time, place, note]);
  await page.waitForTimeout(150);
};

exports.name = 'an outside run is recorded, read out at roll call, and on the admin sheet';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });

    await setDue(page, 'ALPHA', '08:30', 'Court', 'with Sgt Abbott');
    await setDue(page, 'CHARLIE', '07:00', 'Transport');

    // ---- it does not empty the post -------------------------------------------------------
    const day = await dayOf(page, '2026-08-12');
    const e5 = day.byPost.find((b) => b.name === 'E5');
    const booking = day.byPost.find((b) => b.name === 'Booking');
    t.softEq(e5 && e5.filled, 2, 'a deputy due somewhere still holds their post');
    t.softEq(booking && booking.gap, 0,
      'so no post reads as short because somebody is out for an hour');
    t.softEq(day.gaps.length, 0, 'and nothing is reported as a gap');

    // ---- it is on the board where the post is ----------------------------------------------
    const tags = await page.evaluate(() => Array.from(
      document.querySelectorAll('#pane-today .post .tag.due')).map((e) => e.textContent));
    t.soft(tags.indexOf('8:30am Court') >= 0,
      'the post card says it beside the name, in a time anybody can read out', tags.join(' | '));
    t.soft(tags.indexOf('7:00am Transport') >= 0, 'for each of them', tags.join(' | '));

    // ---- roll call is the point of it ------------------------------------------------------
    const rc = await page.evaluate(() => {
      const el = document.querySelector('.rc-due');
      return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    });
    t.soft(/Outside runs today \(2\)/.test(rc), 'roll call gathers them into their own block', rc);
    t.soft(rc.indexOf('CHARLIE') < rc.indexOf('ALPHA'),
      'in the order they happen, not the order the names fall in', rc);
    t.soft(/with Sgt Abbott/.test(rc), 'and carries whatever else they were told', rc);

    // ---- one day, like a move ---------------------------------------------------------------
    const tomorrow = await dayOf(page, '2026-08-13');
    t.softEq(tomorrow.gaps.length, 0, 'tomorrow is unaffected');
    const stillDue = await page.evaluate(() =>
      buildDay('2026-08-13', state.shifts[0].id).working.filter((x) => x.dueAt).length);
    t.softEq(stillDue, 0, 'and nobody is still due somewhere tomorrow -- it does not carry');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- only somebody cleared to leave the building ------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });
    await page.evaluate(() => {
      askDueAt(state.deputies.find((d) => d.name === 'BRAVO').id);
    });
    await page.waitForTimeout(200);

    const r = await page.evaluate(() => ({
      open: document.getElementById('modalOverlay').classList.contains('open'),
      notice: document.getElementById('notice').textContent,
      recorded: Object.keys((state.days['2026-08-12'] || {}).dueAt || {}).length,
    }));
    t.soft(!r.open, 'a deputy not certified for outside runs is not offered one');
    t.soft(/certified for outside runs/i.test(r.notice),
      'and is told why, with the one tick that fixes it', r.notice);
    t.softEq(r.recorded, 0, 'and nothing is recorded against them');

    const buttons = await page.evaluate(() => Array.from(
      document.querySelectorAll('#dayTable button')).map((b) => b.textContent));
    t.soft(buttons.indexOf('Outside run') >= 0,
      'the button is there for the ones who can go', buttons.join(', '));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- half an entry is no use to anybody ---------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });
    await page.evaluate(() => { askDueAt(state.deputies[0].id); });
    await page.waitForFunction(() => document.activeElement.id === 'dueTime');
    await page.evaluate(() => {
      document.getElementById('dueTime').value = '09:00';   // a time, but nowhere to go
      document.querySelector('#modalActions [data-modal-primary]').click();
    });
    await page.waitForTimeout(200);

    const said = await page.evaluate(() => ({
      notice: document.getElementById('notice').textContent,
      recorded: Object.keys((state.days['2026-08-12'] || {}).dueAt || {}).length,
    }));
    t.soft(/time and a place/i.test(said.notice),
      'a time with nowhere to go is refused, and says why', said.notice);
    t.softEq(said.recorded, 0, 'and nothing half-written is kept');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- taking it off again, and surviving a save --------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });
    await setDue(page, 'ALPHA', '08:30', 'Court');

    const onDisk = await page.evaluate(async () => {
      await saveState();
      const st = JSON.parse(localStorage.getItem('sm_state'));
      return (((st.days || {})['2026-08-12'] || {}).dueAt || {});
    });
    t.softEq(Object.keys(onDisk).length, 1, 'it is written to the schedule, not just the screen');

    // The court run is cancelled.
    await page.evaluate(() => { askDueAt(state.deputies.find((d) => d.name === 'ALPHA').id); });
    await page.waitForFunction(() => document.activeElement.id === 'dueTime');
    const buttons = await page.evaluate(() => Array.from(
      document.querySelectorAll('#modalActions button')).map((b) => b.textContent));
    t.soft(buttons.indexOf('Clear it') >= 0,
      'an entry that exists offers to be taken off', buttons.join(', '));
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('#modalActions button'))
        .find((x) => x.textContent === 'Clear it');
      b.click();
    });
    await page.waitForTimeout(200);

    const after = await page.evaluate(() => ({
      live: buildDay('2026-08-12', state.shifts[0].id).working.filter((x) => x.dueAt).length,
      day: !!state.days['2026-08-12'],
      tags: document.querySelectorAll('#pane-today .post .tag.due').length,
    }));
    t.softEq(after.live, 0, 'clearing it takes it off');
    t.softEq(after.tags, 0, 'and off the board');
    t.soft(!after.day, 'and a day with nothing left on it is not kept', String(after.day));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it reaches the sheet that goes to admin -------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'JK-B1', min: 1 }, { name: 'Transport', min: 1 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'JK-B1', certified: true },
        { name: 'RUNNER', group: 'M/T', post: 'Transport', certified: true },
      ],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });
    await setDue(page, 'ALPHA', '08:30', 'Court');

    const block = await page.evaluate(async () => {
      const built = await buildAdminTemplateBytes();
      const parts = await unzipBytes(built.buffer);
      const doc = new DOMParser().parseFromString(
        new TextDecoder().decode(parts['word/document.xml']), 'application/xml');
      const rows = wordTableRows(doc);
      const cellsOf = (i) => Array.from(rows[i].children).filter((n) => n.localName === 'tc');
      const line = (i) => {
        const cells = cellsOf(i);
        const loc = ((cells[4] || {}).textContent || '').trim();
        const dep = ((cells[5] || {}).textContent || '').trim();
        return (loc || dep) ? loc + ' | ' + dep : '';
      };
      /* Five fillable rows, 49 to 53. Row 54 is not one of them: the form prints the standing
         Tuesday/Thursday Mental Health Run on it, and the app leaves that alone. */
      const out = [];
      for (let i = 49; i <= 53; i++) { const l = line(i); if (l) out.push(l); }
      return { out, printedLine: line(54) };
    });

    t.soft(block.out.some((r) => /8:30am Court \| ALPHA/.test(r)),
      'a run given this morning lands under Outside Runs, with its time', block.out.join(' / '));
    t.soft(block.out.some((r) => /Transport \| RUNNER/.test(r)),
      'and the deputy who holds an outside post all day is still there too', block.out.join(' / '));
    t.softEq(block.out.length, 2, 'nobody is listed twice', block.out.join(' / '));
    /* The form's own standing run. Filling over it would take a fixed part of the sheet off,
       and it is the one line on this block that is true whether anybody is scheduled or not. */
    t.softEq(block.printedLine, 'Mental Health Run | ',
      'and the printed Tuesday/Thursday run is left on the form, not written over',
      block.printedLine);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- rubbish in the file is not rendered as a fixture --------------------------------------
  await withApp(base, {
    init: `localStorage.setItem('sm_state', JSON.stringify({
      schemaVersion: 2, postCatalogVersion: 1, shiftCatalogVersion: 1, certs: [],
      shifts: [{ id:'sh_aco', name:'A-Co', order:1 }], groups: [],
      posts: [{ id:'po_e5', name:'E5', min:{} }],
      deputies: [{ id:'dep_ok', name:'ALPHA', standingPostId:'po_e5' }],
      leave: [], otLog: [],
      days: { '2026-08-12': { dueAt: {
        dep_ok:   { time: '25:99', place: 'Court' },
        dep_gone: { time: '08:00', place: 'Court' }
      } } }
    }));`,
  }, async (page, pageErrors) => {
    const kept = await page.evaluate(() =>
      Object.keys(((state.days['2026-08-12'] || {}).dueAt) || {}));
    t.softEq(kept.length, 0,
      'a time that is not a time, and one for a deputy who is gone, are both dropped',
      kept.join(','));
    t.soft(pageErrors.length === 0, 'and the app still starts', pageErrors[0]);
  });
};
