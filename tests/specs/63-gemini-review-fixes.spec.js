'use strict';
// Fixes from Gemini's audit, each confirmed against the code first. (Its fifth point -- the PDF
// and spreadsheet libraries cut off -- came from reading a shortened copy; the suite builds real
// PDFs and workbooks from the whole file on every run.)
//
// 1. Enter did nothing in a date-and-time box or a pick-list: only the text box listened. The
//    guide tells the deputy to press Enter on RETURNED and a new arrival to keep "now".
// 2. A third shift opened early -- 22:30 for 2300-0700 -- read 07:00 that morning as its end,
//    called itself over before it began, held the timer and silenced the alarm.
// 3. The movement sheet printed and saved 25 lines and dropped every movement after that.
// 4. A round's "gap" searched back to the nearest start -- its own -- so it always equalled the
//    round's length instead of the time at the desk before it.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'fixes from the Gemini audit';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    // ---- 1. Enter in the time box and the pick-list ---------------------------------------------
    const when = page.evaluate(() => appDateTime('When did he come back?', new Date(2026, 8, 24, 14, 5), 'Time Back In'));
    await page.waitForSelector('#modalOverlay.open');
    await page.keyboard.press('Enter');
    t.eq(await when, '2026-09-24T14:05', 'Enter in the time box answers it with the time shown');
    const pick = page.evaluate(() => appSelect('Which one?', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], 'Pick'));
    await page.waitForSelector('#modalOverlay.open');
    await page.keyboard.press('Enter');
    t.eq(await pick, 'a', 'Enter in a pick-list answers it with the choice shown');

    // ---- 2. Third shift opened early -------------------------------------------------------------
    const early = await page.evaluate(() => {
      const realDate = Date;
      const at = (h, m) => {
        const fixed = new realDate(2026, 8, 24, h, m, 0).getTime();
        window.Date = class extends realDate {
          constructor(...a) { if (a.length) super(...a); else super(fixed); }
          static now() { return fixed; }
        };
      };
      document.getElementById('shiftStartInput').value = '23:00';
      document.getElementById('shiftEndInput').value = '07:00';
      const out = {};
      for (const [h, m, k] of [[22, 30, 'early'], [23, 30, 'started'], [3, 0, 'overnight'], [8, 0, 'after']]) {
        at(h, m);
        const e = getShiftEndDate();
        out[k] = { day: e.getDate(), hour: e.getHours(), over: shiftIsOver() };
      }
      window.Date = realDate;
      return out;
    });
    t.ok(early.early.day === 25 && !early.early.over, 'opened at 22:30 for 2300-0700: the shift ends tomorrow at 07:00, not over', JSON.stringify(early.early));
    t.ok(early.started.day === 25 && !early.started.over, 'at 23:30 it ends tomorrow, as before', JSON.stringify(early.started));
    t.ok(early.overnight.day === 24 && !early.overnight.over, 'at 03:00 it ends later today, as before', JSON.stringify(early.overnight));
    t.ok(early.after.day === 24 && early.after.over, 'at 08:00 it is over, as before', JSON.stringify(early.after));

    // ---- 3. More than 25 movements ---------------------------------------------------------------
    const rows = await page.evaluate(() => {
      window.print = () => {};
      movementLog = [];
      for (let i = 0; i < 28; i++) movementLog.push({ timeIn: '', timeOut: '1200', outMs: Date.now(), destination: 'Court',
        name: 'MAN NUMBER ' + (i + 1), cell: String(i + 1) + 'A', so: '', remarks: '40' });
      printMovementSheet();
      return document.getElementById('printSheet').textContent;
    });
    t.ok(/MAN NUMBER 26/.test(rows) && /MAN NUMBER 28/.test(rows), 'a 28-movement day prints all 28 lines');

    // ---- 4. Gap between rounds -------------------------------------------------------------------
    const gap = await page.evaluate(() => {
      const t0 = Date.now();
      log = [{ type: 'complete', time: new Date(t0 - 60 * 60000) }];
      lastRoundCompleteTime = new Date(t0 - 60 * 60000);
      deadline = t0 + 60000;
      isOnRound = true;
      roundStartTime = new Date(t0 - 10 * 60000);           // left the desk 50 min after the last round
      log.push({ type: 'start', time: roundStartTime });
      toggleRound({ skipInventoryPrompt: true });
      const c = log.filter((e) => e.type === 'complete').pop();
      return { gap: Math.round(c.gapSeconds / 60), dur: Math.round(c.durationSeconds / 60) };
    });
    t.eq(gap.dur, 10, 'the round lasted ten minutes');
    t.eq(gap.gap, 50, 'and the gap is the fifty minutes at the desk before it, not the round again');

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
