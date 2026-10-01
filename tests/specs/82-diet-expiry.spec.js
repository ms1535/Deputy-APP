'use strict';
// A diet ends at the beginning of its local expiration date. An expired row remains on the
// imported report for reference, but must leave the inmate's current tags and remembered data.
const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;
const LOCAL = { timezoneId: 'America/New_York' };
const BEFORE = new Date('2026-10-01T03:59:59.999Z');
const MIDNIGHT = new Date('2026-10-01T04:00:00.000Z');

exports.name = 'expired diets leave inmates at local midnight and stay cleared';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT, context: LOCAL }, async (page, errors) => {
    await page.clock.setFixedTime(BEFORE);
    await page.evaluate(async () => {
      appAlert = async () => {};
      document.getElementById('postInput').value = 'E5';
      currentRoster = [
        { id: '0100001', cell: '1A', name: 'ALPHA, ANDREW', tags: ['2DEP'], dietType: '', dietExp: '' },
        { id: '0100002', cell: '1B', name: 'BRAVO, BEN', tags: ['MEDS'], meds: 'AM', dietType: '', dietExp: '' },
        { id: '0100003', cell: '1C', name: 'CHARLIE, CARL', tags: [], dietType: '', dietExp: '' },
        { id: '0100004', cell: '1D', name: 'DELTA, DAVID', tags: [], dietType: '', dietExp: '' },
        { id: '0100005', cell: '2A', name: 'ECHO, EDWARD', tags: [], dietType: '', dietExp: '' },
        { id: '0100006', cell: '2B', name: 'FOXTROT, FRANK', tags: ['DIET'], dietType: 'Manual without end date', dietExp: 'No Exp' },
        { id: '0100007', cell: '2C', name: 'GOLF, GEORGE', tags: ['DIET'], dietType: 'Manual invalid date', dietExp: '2/30/2026' },
      ];
      let reply = 0;
      appPrompt = async () => (++reply === 1 ? 'Manual Kosher' : '10/01/26');
      await addTagToInmate(1, 'DIET');
      diets = [
        { so: '0100001', name: 'ALPHA, ANDREW', cell: '1A', unit: 'E5', diet: 'Bland', note: 'Egg allergy', exp: '10/1/2026' },
        { so: '0100003', name: 'CHARLIE, CARL', cell: '1C', unit: 'E5', diet: 'Low Salt', note: '', exp: '2026-10-01' },
        { so: '0100004', name: 'DELTA, DAVID', cell: '1D', unit: 'E5', diet: 'Bland', note: '', exp: '10/1/2026' },
        { so: '0100004', name: 'DELTA, DAVID', cell: '1D', unit: 'E5', diet: 'Lactose Intolerance', note: '', exp: '10/2/2026' },
        { so: '0100004', name: 'DELTA, DAVID', cell: '1D', unit: 'E5', diet: 'Peanut Allergy', note: '', exp: '' },
        { so: '0100005', name: 'ECHO, EDWARD', cell: '2A', unit: 'E5', diet: 'Double Portions', note: '', exp: 'not a date' },
      ];
      currentRoster.forEach(rememberInmateTags);
      saveDiets();
      applyDietsToRoster();
      renderDiets();
      filterRoster();
    });
    const before = await page.evaluate(() => ({
      expired: ['10/1/2026', '10/01/26', '2026-10-01'].map(exp => dietExpired({ exp })),
      rows: currentRoster,
    }));
    t.ok(before.expired.every(x => x === false), 'US, short US, and ISO dates stay active until local midnight');
    t.ok(before.rows.slice(0, 3).every(r => r.tags.includes('DIET')), 'imported and manually entered diets are on inmates before expiration');
    t.ok(/Bland \+ Lactose Intolerance \+ Peanut Allergy/.test(before.rows[3].dietType), 'all three current diets are shown before the earliest one ends');

    await page.clock.setFixedTime(MIDNIGHT);
    const after = await page.evaluate(() => {
      applyDietsToRoster();
      renderDiets();
      return {
        expired: ['10/1/2026', '10/01/26', '2026-10-01'].map(exp => dietExpired({ exp })),
        unchanged: ['', 'No Exp', 'no end date', 'not a date', '2/30/2026', '2026-02-30', '13/1/2026'].map(exp => dietExpired({ exp })),
        rows: currentRoster,
        summaryExpired: dietSummaryFor('0100001'),
        summaryMixed: dietSummaryFor('0100004'),
        panel: document.getElementById('dietList').textContent,
        roster: document.getElementById('rosterList').textContent,
        list: diets,
        stored: JSON.parse(localStorage.getItem('jail_universal_roster')),
        remembered: JSON.parse(localStorage.getItem('jail_known_inmates')),
      };
    });
    t.ok(after.expired.every(Boolean), 'expiration includes the exact local midnight boundary');
    t.ok(after.unchanged.every(x => x === false), 'missing, No Exp, and invalid calendar dates do not expire');
    after.rows.slice(0, 3).forEach(r => {
      t.ok(!r.tags.includes('DIET') && !r.dietType && !r.dietExp, `${r.name}'s expired diet and tag are cleared`);
    });
    t.ok(after.rows[0].tags.includes('2DEP'), 'expiring the diet retains the inmate\'s other safety tags');
    t.ok(after.rows[1].tags.includes('MEDS') && after.rows[1].meds === 'AM', 'expiring a manual diet retains the inmate\'s med-pass schedule');
    t.eq(after.summaryExpired, null, 'the current summary excludes a fully expired imported diet');
    t.eq(after.summaryMixed.type, 'Lactose Intolerance + Peanut Allergy', 'only the expired member of multiple diets is removed');
    t.eq(after.summaryMixed.exp, '10/2/2026', 'the remaining summary uses the next current expiration date');
    t.ok(after.rows[3].tags.includes('DIET'), 'a remaining current or unlimited diet keeps the DIET tag');
    t.eq(after.rows[4].dietType, 'Double Portions', 'an imported diet with an invalid date remains current');
    t.eq(after.rows[5].dietType, 'Manual without end date', 'a manual No Exp diet is unchanged');
    t.eq(after.rows[6].dietType, 'Manual invalid date', 'a manual invalid calendar date is unchanged');
    t.eq(after.list.length, 6, 'expired imported rows remain in the diet report');
    t.ok(/Bland -- Egg allergy -- EXPIRED 10\/1\/2026/.test(after.panel), 'the expired imported diet is visibly marked in the retained panel');
    t.ok(!/DIET: Bland|DIET: Low Salt|Manual Kosher/.test(after.roster), 'current roster rows no longer display expired diets');
    t.ok(after.stored.slice(0, 3).every(r => !r.tags.includes('DIET') && !r.dietType && !r.dietExp), 'the persisted roster is cleared as well as the screen');
    t.ok(['0100001', '0100002'].every(id => {
      const r = after.remembered['SO:' + id];
      return r && !r.tags.includes('DIET') && !r.dietType && !r.dietExp;
    }), 'remembered inmate data cannot bring back expired diets');

    await page.reload();
    await page.waitForFunction(() => typeof applyDietsToRoster === 'function');
    const reload = await page.evaluate(() => ({ rows: currentRoster, list: diets }));
    t.ok(reload.rows.slice(0, 3).every(r => !r.tags.includes('DIET') && !r.dietType), 'reloading does not restore expired imported or manual diets');
    t.eq(reload.list.length, 6, 'reloading preserves expired report rows for reference');

    const reimported = await page.evaluate(async () => {
      appAlert = async () => {};
      await processPastedRoster({ quiet: true, text: '1A 0100001 ALPHA ANDREW 1B 0100002 BRAVO BEN 1C 0100003 CHARLIE CARL 1D 0100004 DELTA DAVID 2A 0100005 ECHO EDWARD 2B 0100006 FOXTROT FRANK 2C 0100007 GOLF GEORGE' });
      loadDiets();                 // the same saved report, with unchanged expiration dates
      applyDietsToRoster();
      return currentRoster;
    });
    t.eq(reimported.length, 7, 'the same inmates can be imported again from the housing report');
    t.ok(reimported.slice(0, 3).every(r => !r.tags.includes('DIET') && !r.dietType), 'roster re-import and the unchanged diet report do not restore expired tags');
    t.eq(reimported[3].dietType, 'Lactose Intolerance + Peanut Allergy', 're-import preserves the still-current members of multiple diets');
    t.eq(errors.length, 0, 'date changes, clearing, reload, and re-import produce no page errors');
  });

  await withApp(base, { init: INIT, context: LOCAL }, async (page, errors) => {
    // Install before the reload so the app's own midnight timeout is registered with the
    // controlled clock. No calls to applyDietsToRoster or tick are made after midnight.
    await page.clock.install({ time: new Date('2026-10-01T03:59:58.000Z') });
    await page.clock.pauseAt(new Date('2026-10-01T03:59:59.000Z'));
    await page.evaluate(() => {
      document.getElementById('postInput').value = 'E5';
      currentRoster = [
        { id: '0100101', cell: '3A', name: 'IDLE, IMPORTED', tags: [], dietType: '', dietExp: '' },
        { id: '0100102', cell: '3B', name: 'IDLE, MANUAL', tags: ['DIET', '2DEP'], dietType: 'Kosher', dietExp: '2026-10-01' },
      ];
      diets = [{ so: '0100101', cell: '3A', name: 'IDLE, IMPORTED', unit: 'E5', diet: 'Bland', note: '', exp: '10/1/2026' }];
      currentRoster.forEach(rememberInmateTags);
      saveRosterData(); saveDiets();
    });
    await page.reload();
    await page.waitForFunction(() => typeof applyDietsToRoster === 'function');
    t.ok(await page.evaluate(() => !isOnRound && !deadline), 'the overnight app is idle with no round countdown running');
    await page.clock.runFor(999);
    t.ok(await page.evaluate(() => currentRoster.every(r => r.tags.includes('DIET'))), 'both diets remain current one millisecond before midnight');
    await page.clock.runFor(1);
    const overnight = await page.evaluate(() => ({
      rows: currentRoster,
      list: diets,
      panel: document.getElementById('dietList').textContent,
      stored: JSON.parse(localStorage.getItem('jail_universal_roster')),
    }));
    t.ok(overnight.rows.every(r => !r.tags.includes('DIET') && !r.dietType && !r.dietExp), 'an app left open removes imported and manual diets automatically at midnight');
    t.ok(overnight.stored.every(r => !r.tags.includes('DIET') && !r.dietType), 'automatic expiration persists the cleared roster');
    t.ok(overnight.rows[1].tags.includes('2DEP'), 'automatic expiration retains other inmate tags');
    t.eq(overnight.list.length, 1, 'automatic expiration retains the imported diet row');
    t.ok(/EXPIRED 10\/1\/2026/.test(overnight.panel), 'the report panel updates to expired at midnight without a manual refresh');
    t.eq(errors.length, 0, 'the automatic midnight sweep produces no page errors');
  });

  await withApp(base, { init: INIT, context: LOCAL }, async (page, errors) => {
    await page.clock.setFixedTime(BEFORE);
    await page.evaluate(() => {
      currentRoster = [{ id: 'N/A', cell: '4A', name: 'SLEEP, RETURN', tags: ['DIET'], dietType: 'Bland', dietExp: '10/1/2026' }];
      diets = [];
      rememberInmateTags(currentRoster[0]); saveRosterData(); filterRoster();
    });
    // Date changes without delivering timer callbacks, as when a computer sleeps or a tab is
    // throttled. Returning to the app must catch up even with an empty imported diet list.
    await page.clock.setFixedTime(new Date('2026-10-01T04:10:00.000Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    t.ok(await page.evaluate(() => !currentRoster[0].tags.includes('DIET') && !currentRoster[0].dietType), 'returning to a sleeping app clears an expired manual diet even without an SO number');
    t.ok(await page.evaluate(() => {
      const r = recallInmateTags(currentRoster[0]);
      return !r || (!r.tags.includes('DIET') && !r.dietType && !r.dietExp);
    }), 'the catch-up sweep also clears remembered diet data');
    t.eq(errors.length, 0, 'the focus catch-up produces no page errors');
  });
};
