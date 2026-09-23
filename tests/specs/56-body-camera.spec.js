'use strict';
// "Remind us each time we get up that we have a body camera and it's powered on."
//
// Two moments. While the countdown is warning or overdue -- the deputy is about to get up --
// a blue line under the clock says to have the camera on. As the round is stamped it asks
// once more, with IT'S ON to clear it, and it stays until answered or the round is finished.
// Not a dialog (it would move the round's start time, and trays/meds open a round with no
// click), and not written to the shift log. A switch in Post Settings turns it off.

const { withApp } = require('../lib');

const note = (page) => page.evaluate(() => {
  const box = document.getElementById('bodyCamNote');
  return {
    shown: getComputedStyle(box).display !== 'none',
    text: document.getElementById('bodyCamText').textContent,
    button: getComputedStyle(document.getElementById('bodyCamAck')).display !== 'none',
  };
});

const MID_SHIFT = () => {
  document.getElementById('shiftStartInput').value = '07:00';
  const e = new Date(Date.now() + 6 * 3600000);
  document.getElementById('shiftEndInput').value =
    String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
  lastRoundCompleteTime = new Date(Date.now() - 3600000);
  isOnRound = false;
  heldOverShiftMs = null;
};

exports.name = 'the body camera reminder when getting up';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      await page.evaluate(MID_SHIFT);

      // Plenty of time left: nothing.
      await page.evaluate(() => { deadline = Date.now() + 30 * 60000; tick(); });
      t.eq((await note(page)).shown, false, 'nothing shows while the round is a long way off');

      // Coming due: the reminder before getting up, with no button to answer.
      await page.evaluate(() => { warningSelect.value = '5'; deadline = Date.now() + 2 * 60000; tick(); });
      let n = await note(page);
      t.ok(n.shown && /before you get up/i.test(n.text), 'while the round is coming due it says to have the camera on', n.text);
      t.eq(n.button, false, 'that one is a reminder, not a question');

      // Overdue: still there.
      await page.evaluate(() => { deadline = Date.now() - 5000; tick(); });
      t.ok((await note(page)).shown, 'still showing while the round is overdue');

      // Getting up: the question, with IT'S ON.
      const logBefore = await page.evaluate(() => log.length);
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));
      await page.evaluate(() => tick());
      n = await note(page);
      t.ok(n.shown && /BODY CAMERA/.test(n.text) && /powered on\?/.test(n.text),
        'starting the round asks whether the camera is on and powered on', n.text);
      t.ok(n.button, 'with a button to answer it');

      // Answered: gone for the rest of this round, and nothing written about the deputy.
      await page.evaluate(() => document.getElementById('bodyCamAck').click());
      await page.evaluate(() => tick());
      t.eq((await note(page)).shown, false, "IT'S ON clears it");
      const added = await page.evaluate((k) => log.slice(k).map((e) => e.text || e.type).join(' | '), logBefore);
      t.ok(!/CAMERA/i.test(added), 'nothing about the camera goes in the shift log', added);

      // Unanswered: finishing the round clears it anyway.
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));   // sit down
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));   // up again
      await page.evaluate(() => tick());
      t.ok((await note(page)).shown, 'asked again on the next round');
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));
      await page.evaluate(() => { deadline = Date.now() + 30 * 60000; tick(); });
      t.eq((await note(page)).shown, false, 'finishing the round clears an unanswered one');

      // A tray pass opens the round with no click on the round button -- still asked.
      await page.evaluate(() => handleToggle('TRAYS'));
      await page.evaluate(() => tick());
      t.ok((await note(page)).shown, 'a round opened by the tray button is asked about too');
      await page.evaluate(() => handleToggle('TRAYS'));

      // Switched off in Post Settings, and remembered.
      await page.evaluate(() => {
        const sel = document.getElementById('bodyCamToggle');
        sel.value = 'off'; sel.dispatchEvent(new Event('change'));
        deadline = Date.now() - 5000; tick();
      });
      t.eq((await note(page)).shown, false, 'turned off: nothing before the round');
      await page.evaluate(() => { toggleRound({ skipInventoryPrompt: true }); tick(); });
      t.eq((await note(page)).shown, false, 'turned off: nothing at the start of it');
      t.eq(await page.evaluate(() => localStorage.getItem('jail_bodycam_reminder')), 'off', 'the setting is saved');

      t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
    });
};
