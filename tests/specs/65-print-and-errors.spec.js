'use strict';
// From Muse's review, both confirmed in the code:
//
// 1. Every print logged "... PRINTED" before the dialog opened, so Cancel still put a sheet in
//    the shift log. The browser cannot tell the page what happened, so it asks: only "Yes, it
//    printed" records it -- and for the floorboard, only that clears the end-of-shift reminder.
// 2. Nothing caught a failure nobody had caught already. An export that threw half way went to
//    the console and the deputy walked away believing it saved. It now puts a banner up -- a
//    banner, not a dialog, so it cannot land on a question the deputy is already answering.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'print is recorded only when it printed, and failures are shown';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT, askPrinted: true }, async (page, pageErrors) => {
    const r = await page.evaluate(async () => {
      window.print = () => {};
      const asked = [];
      let answer = false;
      appConfirm = async (m) => { asked.push(m); return answer; };
      currentRoster = [{ id: '1', cell: '1A', name: 'A, B', tags: [] }, { id: '2', cell: '1B', name: 'C, D', tags: [] }];
      shiftStartRosterCount = 1; floorboardSavedAtCount = null;
      const count = () => log.filter((e) => /FLOORBOARD PRINTED/.test(e.text || '')).length;
      await printFloorboard();
      const no = { lines: count(), saved: floorboardSavedAtCount, asked: asked.slice() };
      answer = true;
      await printFloorboard();
      await printMovementSheet();
      const yes = { lines: count(), saved: floorboardSavedAtCount,
                    movement: log.some((e) => e.text === 'MOVEMENT SHEET PRINTED') };
      return { no, yes };
    });
    t.ok(r.no.asked.some((m) => /Did the floorboard print\?/.test(m)), 'after the dialog it asks whether it printed', JSON.stringify(r.no.asked));
    t.ok(r.no.lines === 0 && r.no.saved === null, 'No: nothing in the log, and the floorboard reminder stays', JSON.stringify(r.no));
    t.ok(r.yes.lines === 1 && r.yes.saved === 2 && r.yes.movement, 'Yes: it goes in the log, and the reminder clears', JSON.stringify(r.yes));

    // ---- A failure nobody caught ----------------------------------------------------------------
    await page.evaluate(() => { setTimeout(() => { Promise.reject(new Error('Workbook write failed')); }, 0); });
    await page.waitForTimeout(150);
    const bar = await page.evaluate(() => ({ shown: getComputedStyle(document.getElementById('appErrorBar')).display !== 'none',
      text: document.getElementById('appErrorBar').textContent }));
    t.ok(bar.shown && /did not finish/.test(bar.text) && /Workbook write failed/.test(bar.text),
      'an unhandled failure puts up a banner saying the last step may not have finished', bar.text);
    const modal = await page.evaluate(() => document.getElementById('modalOverlay').classList.contains('open'));
    t.eq(modal, false, 'as a banner -- no dialog over whatever the deputy was doing');
    // Playwright reports the rejection as a page error; that is the point of this check.
    t.ok(pageErrors.every((m) => /Workbook write failed/.test(m)), 'no other page errors', pageErrors.join(' | '));
  });
};
