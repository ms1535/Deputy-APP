'use strict';
// Two things that have to hold together:
//
// 1. The post inventory is done at the desk. The offer has to be answered BEFORE the round is
//    stamped, or the shift log says a round started at a minute the deputy spent standing at
//    the desk filling in a form. Saying yes opens the form and does not start the round.
//
// 2. The trays/meds/count buttons open a round by calling toggleRound directly, not by
//    clicking the master button. Going through the button re-raises the inventory offer mid
//    tray pass, and -- because the listener is async -- opens the round after handleToggle has
//    already set the TRAYS flag, so the round start wipes it and the tray pass vanishes from
//    the round line.
//
// Both have been reverted once by an outside edit.

const { withApp } = require('../lib');

exports.name = 'the inventory offer, the round, and the tray pass';

exports.run = async (base, t) => {
  const clearInv = () => localStorage.removeItem('jail_inventory_done');
  const modalOpen = (page) => page.evaluate(() => document.getElementById('modalOverlay').classList.contains('open'));
  const answer = (page, which) => page.evaluate((w) => {
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    (w === 'ok' ? bs[bs.length - 1] : bs[0]).click();
  }, which);
  const state = (page) => page.evaluate(() => ({
    onRound: isOnRound,
    starts: log.filter((e) => e.type === 'start').length,
    inv: document.getElementById('invOverlay').classList.contains('open'),
  }));

  // ---- offer is answered before the round is stamped ----------------------------------
  await withApp(base, {}, async (page) => {
    await page.evaluate(clearInv);
    await page.click('#masterBtn');
    await page.waitForTimeout(500);

    t.soft(await modalOpen(page), 'the inventory offer appears on the first press');
    let v = await state(page);
    t.soft(v.onRound === false, 'round has NOT started while the offer is unanswered');
    t.soft(v.starts === 0, 'no "start" line written while the offer is unanswered');

    await answer(page, 'ok');
    await page.waitForTimeout(600);
    v = await state(page);
    t.soft(v.inv === true, 'saying yes opens the inventory');
    t.soft(v.onRound === false, 'saying yes does NOT start the round -- they are still at the desk');
    t.soft(v.starts === 0, 'saying yes writes no "start" line');

    await page.evaluate(() => document.getElementById('invOverlay').classList.remove('open'));
    await page.click('#masterBtn');
    await page.waitForTimeout(500);
    t.soft((await modalOpen(page)) === false, 'the offer is once a shift, not once a press');
    v = await state(page);
    t.soft(v.onRound === true, 'pressing again on the way out starts the round');
    t.soft(v.starts === 1, 'exactly one "start" line');
  });

  // ---- declining starts the round there and then ---------------------------------------
  await withApp(base, {}, async (page) => {
    await page.evaluate(clearInv);
    await page.click('#masterBtn');
    await page.waitForTimeout(400);
    await answer(page, 'cancel');
    await page.waitForTimeout(500);
    const v = await state(page);
    t.soft(v.inv === false, 'declining does not open the inventory');
    t.soft(v.onRound === true, 'declining starts the round immediately');
    t.soft(v.starts === 1, 'declining writes exactly one "start" line');
  });

  // ---- a shift that opens with a tray pass ---------------------------------------------
  await withApp(base, {}, async (page) => {
    await page.evaluate(clearInv);
    await page.click('#btnTrays');
    await page.waitForTimeout(600);

    t.soft((await modalOpen(page)) === false,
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
