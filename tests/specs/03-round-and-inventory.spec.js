'use strict';
// Two things that have to hold together:
//
// 1. A new shift follows the actual handoff: shift/last round, opening count/supervisors,
//    inventory, then the first round as the beginning physical headcount. Closing an unfinished
//    inventory must not skip it, and no round may be stamped while the deputy is still at the desk.
//
// 2. The trays/meds buttons open a round by calling toggleRound directly, not by
//    clicking the master button. Going through the button re-raises the inventory offer mid
//    tray pass, and -- because the listener is async -- opens the round after handleToggle has
//    already set the TRAYS flag, so the round start wipes it and the tray pass vanishes from
//    the round line.
//
// Both have been reverted once by an outside edit.

const { withApp, FAKE_SHARE, linkFakeShare, answerBodyCam } = require('../lib');

exports.name = 'the shift-start flow, first headcount, and tray pass';

exports.run = async (base, t) => {
  const state = (page) => page.evaluate(() => ({
    onRound: isOnRound,
    starts: log.filter((e) => e.type === 'start').length,
    inv: document.getElementById('invOverlay').classList.contains('open'),
    shift: document.getElementById('shiftOpenOverlay').classList.contains('open'),
    stage: shiftStartupStage(),
    button: document.getElementById('masterBtn').textContent.trim(),
    hadCount: roundHasCount,
    imacs: document.getElementById('imacsCountOverlay').classList.contains('open'),
  }));

  // ---- the opening handoff leads to inventory before any round is stamped ---------------
  // answerBodyCam: every round now starts with the full-screen body camera stop, and the deputy
  // answers it before the next press of the round button can reach anything (spec 56).
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` + answerBodyCam }, async (page) => {
    await linkFakeShare(page);
    await page.click('#masterBtn');
    await page.waitForTimeout(200);

    let v = await state(page);
    t.soft(v.shift === true, 'the first press opens Start Your Shift');
    t.soft(v.onRound === false && v.starts === 0, 'opening setup does not stamp a round');

    await page.evaluate(async () => {
      document.getElementById('soShift').value = 'B';
      document.getElementById('soLastRound').value = '14:30';
      document.getElementById('soDeputy').value = 'Dep. Smith #402';
      document.getElementById('soCount').value = '42';
      await submitShiftStart();
    });
    await page.waitForTimeout(300);
    v = await state(page);
    t.soft(v.inv === true && v.stage === 'inventory', 'saving the opening moves directly to post inventory');
    t.soft(v.onRound === false && v.starts === 0, 'inventory work is still at the desk, with no round stamped');
    t.soft(await page.evaluate(() => document.getElementById('shiftStartInput').value === '15:00'),
      'the selected BCO shift sets the shift times');
    t.soft(await page.evaluate(() => log.some(e => e.type === 'handoff') &&
      log.some(e => e.type === 'event' && /^BCO ON SHIFT /.test(e.text))),
      'the previous round and opening line are both logged');

    await page.evaluate(() => closePostInventory());
    await page.waitForTimeout(100);
    v = await state(page);
    t.soft(v.stage === 'inventory' && /Complete Post Inventory/.test(v.button),
      'closing an unfinished inventory leaves that step waiting');
    await page.click('#masterBtn');
    await page.waitForTimeout(150);
    v = await state(page);
    t.soft(v.inv === true, 'the large button brings the unfinished inventory back');

    // The PDF save path is covered by the form specs; advance as a successful save would.
    await page.evaluate(() => { closePostInventory(); setShiftStartupStage('headcount'); });
    v = await state(page);
    t.soft(/Beginning Physical Headcount/.test(v.button), 'inventory completion reveals the correct first-round action');
    await page.click('#masterBtn');
    await page.waitForTimeout(200);
    v = await state(page);
    t.soft(v.onRound === true && v.starts === 1, 'the beginning headcount button starts exactly one round');
    t.soft(v.hadCount === true && v.stage === 'headcount-active',
      'the first round carries COUNT and keeps startup attached to that round');

    await page.click('#masterBtn');
    await page.waitForTimeout(250);
    v = await state(page);
    t.soft(v.onRound === false && v.imacs === true && v.stage === 'imacs',
      'sitting down from the beginning headcount opens the required IMACS clearance');
    t.soft(/Clear Beginning Count in IMACS/.test(v.button),
      'the main button cannot advance to another round while IMACS is waiting');

    await page.reload();
    await page.waitForTimeout(800);
    v = await state(page);
    t.soft(v.imacs === true && v.stage === 'imacs', 'a reload cannot bypass the IMACS clearance');
    await page.click('#imacsCountOverlay button');
    await page.waitForTimeout(150);
    v = await state(page);
    t.soft(v.imacs === false && v.stage === '', 'only the confirmation releases the shift');
    t.soft(await page.evaluate(() => log.some(e => e.type === 'event' && /CLEARED WITH SLATING IN IMACS/.test(e.text))),
      'the clearance is written to the shift log');
  });

  // ---- a shift that opens with a tray pass ---------------------------------------------
  await withApp(base, { init: answerBodyCam }, async (page) => {
    await page.evaluate(() => localStorage.setItem('jail_inventory_done', 'skip'));
    await page.click('#btnTrays');
    await page.waitForTimeout(600);

    t.soft((await page.evaluate(() => document.getElementById('modalOverlay').classList.contains('open'))) === false,
      'no inventory offer in the middle of a tray pass');
    const mid = await page.evaluate(() => ({ onRound: isOnRound, hadTrays: roundHasTrays }));
    t.soft(mid.onRound === true, 'the tray button opens the round synchronously');
    t.soft(mid.hadTrays === true, 'the TRAYS flag is set on the open round');

    await page.click('#btnTrays');
    await page.waitForTimeout(700);
    const done = await page.evaluate(() => {
      const c = log.filter((e) => e.type === 'complete').slice(-1)[0];
      return { asTrayPass: c ? !!c.hadTrays : null, paper: document.getElementById('paperVerbatim').textContent };
    });
    t.soft(done.asTrayPass === true,
      'the finished round is recorded as a tray pass, not a plain round');
    t.soft(/floor cards/i.test(done.paper),
      'the paper-log wording names the floor cards', done.paper);
  });
};
