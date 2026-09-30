'use strict';
// "I want the security timer to shorten itself to go off sooner after the tray pass is
//  completed, so the next round is trays and trash ... it takes a little bit of time."
//
// After the round with the tray pass in it, the countdown is cut short by the Post Settings
// amount (default 10 minutes), so the deputy gets up sooner for the trays-and-trash pickup.
// Only that one countdown: the round after goes back to the normal time, whether or not the
// pickup button was pressed. Never less than five minutes away.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'the round after the tray pass comes due sooner, for trays and trash';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const minsLeft = () => page.evaluate(() => Math.round((deadline - Date.now()) / 60000));
    await page.evaluate(() => {
      appConfirm = async () => false; appAlert = async () => {};
      intervalMinutes = 52;
      const e = new Date(Date.now() + 10 * 3600000);        // shift end well away
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
    });

    t.eq(await page.evaluate(() => document.getElementById('trashEarlySelect').value), '10',
      'Post Settings: Trays & Trash Round, due 10 min sooner by default');

    // Tray pass: starts a round, FIN TRAYS closes it.
    await page.evaluate(async () => { await handleToggle('TRAYS'); await handleToggle('TRAYS'); tick(); });
    t.eq(await minsLeft(), 42, 'after the tray pass the next check is 10 minutes sooner (52 - 10)');
    t.ok(/trays & trash next, due 10 min sooner/.test(await page.evaluate(() => document.getElementById('clockSub').textContent)),
      'and the line under the clock says why', await page.evaluate(() => document.getElementById('clockSub').textContent));

    // Changing the setting moves this countdown straight away.
    await page.evaluate(() => { const s = document.getElementById('trashEarlySelect'); s.value = '15'; s.dispatchEvent(new Event('change')); });
    t.eq(await minsLeft(), 37, 'set to 15 sooner, it moves to 37');

    // The pickup button does not add more time.
    await page.evaluate(async () => { await handleToggle('TRAYS'); tick(); });
    t.ok(/TRAYS AND TRASH COLLECTED FROM THE UNIT/.test(await page.evaluate(() => log[log.length - 1].text || '')), 'the pickup is logged');

    // The next plain round goes back to the normal time.
    await page.evaluate(async () => { await toggleRound({ skipInventoryPrompt: true }); await toggleRound({ skipInventoryPrompt: true }); tick(); });
    t.eq(await minsLeft(), 52, 'the round after is back to the normal 52');
    t.ok(!/trays & trash/.test(await page.evaluate(() => document.getElementById('clockSub').textContent)), 'and the note is gone');

    // A tray pass whose pickup nobody pressed: only the one countdown after it is shorter.
    await page.evaluate(async () => { await handleToggle('TRAYS'); await handleToggle('TRAYS'); tick(); });
    t.eq(await minsLeft(), 37, 'another tray pass: sooner again');
    await page.evaluate(async () => { await toggleRound({ skipInventoryPrompt: true }); await toggleRound({ skipInventoryPrompt: true }); tick(); });
    t.eq(await minsLeft(), 52, 'the round after it is normal even though the pickup button was never pressed');

    // Off.
    await page.evaluate(() => { const s = document.getElementById('trashEarlySelect'); s.value = '0'; s.dispatchEvent(new Event('change')); });
    // The last pass's trays are still out, so the tray button's next press is their pickup.
    await page.evaluate(async () => { await handleToggle('TRAYS'); await handleToggle('TRAYS'); await handleToggle('TRAYS'); tick(); });
    t.eq(await minsLeft(), 52, 'Normal time: no change after the tray pass');

    // Never closer than five minutes.
    await page.evaluate(() => { intervalMinutes = 12; const s = document.getElementById('trashEarlySelect'); s.value = '20'; s.dispatchEvent(new Event('change')); });
    t.eq(await minsLeft(), 5, 'a short interval is never cut below five minutes');

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
