'use strict';
// "When someone leaves the floor it's not logged. We log that in our book and update the
//  count in our book -- so the count is 30, someone leaves, N/C is 29 now."
//
// Two separate holes. Somebody arriving on the unit or leaving it for good reached the
// movement sheet and nothing else -- and only then if whoever was at the desk typed a place
// into the prompt. Cancel the question and the population changed with no line anywhere.
//
// And no line carried the count. The count is the reason the entry exists: the book gets a
// name and a new number, and the number is what the next shift and the sergeant read.
//
// What counts is bodies on the floor, not names on the roster. A man at rec is on the unit.
// A man at court is not.

const { withApp } = require('../lib');

const ROSTER = () => {
  currentRoster = [
    { id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '2', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] },
    { id: '3', cell: '1C', name: 'CHARLIE, MARCUS', tags: [] },
  ];
  saveRosterData(); filterRoster();
  // A shift has to be underway or these are roster corrections, not movements.
  deadline = Date.now() + 600000;
  lastRoundCompleteTime = new Date();
  log.push({ type: 'event', time: new Date(), text: 'BEGINNING COUNT 3' });
};

const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));
const last = async (page) => (await events(page)).slice(-1)[0];
const countShown = (page) => page.evaluate(() => document.getElementById('inmateCountDisplay').textContent);

exports.name = 'the count in the log book';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => { appConfirm = async () => true; appAlert = async () => {}; });

    t.eq(await page.evaluate(() => floorCount()), 3, 'three on the floor to start');
    t.eq(await countShown(page), '3', 'and the roster header says so');

    // ---- Out of the unit --------------------------------------------------------------------
    await page.evaluate(async () => {
      // The real path: type who, pick where, confirm when.
      appPrompt = async () => '1A';
      appSelect = async () => 'Court';
      appDateTime = async (m, d) => d;
      await handleEscortClick();
    });
    await page.waitForTimeout(200);
    t.eq(await page.evaluate(() => floorCount()), 2, 'a man at court is off the floor');
    t.soft(/ESCORT OUT: ALPHA, ANDREW \(1A\) to Court at \d{2}:\d{2} -- N\/C 2/.test(await last(page)),
      'and the log line carries the new count', await last(page));
    t.eq(await countShown(page), '2 ON FLOOR / 3',
      'the header separates who is on the floor from who is on the unit');

    // The movement sheet's count column is the same number, for the same reason.
    t.eq(await page.evaluate(() => movementLog[movementLog.length - 1].remarks), '2',
      'the movement sheet gets the floor count, not the roster size');

    // ---- Back again ---------------------------------------------------------------------------
    await page.evaluate(() => returnEscort(activeEscorts[0].id));
    await page.waitForTimeout(200);
    t.soft(/ESCORT RETURNED: ALPHA, ANDREW \(1A\) from Court -- N\/C 3/.test(await last(page)),
      'coming back puts the count back, on the line', await last(page));
    t.eq(await countShown(page), '3', 'and the header goes back to one number');

    // ---- Somebody new on the unit -------------------------------------------------------------
    await page.evaluate(async () => {
      appPrompt = async () => 'Booking';
      document.getElementById('newCell').value = '2A';
      document.getElementById('newInmate').value = 'DELTA, DAVID';
      document.getElementById('newSO').value = '0443608';
      await addInmate();
    });
    await page.waitForTimeout(200);
    t.soft(/INMATE IN: DELTA, DAVID \(2A\) from Booking -- N\/C 4/.test(await last(page)),
      'an arrival is on the log at last, with where from and the new count', await last(page));
    t.eq(await page.evaluate(() => floorCount()), 4, 'four on the floor');

    // ---- Somebody gone for good ---------------------------------------------------------------
    await page.evaluate(async () => {
      appPrompt = async () => 'Released';
      await deleteInmate(currentRoster.findIndex((r) => r.cell === '1B'));
    });
    await page.waitForTimeout(200);
    t.soft(/INMATE OUT: BRAVO, BRENDAN \(1B\) to Released -- N\/C 3/.test(await last(page)),
      'and a departure, with where to and the new count', await last(page));

    // Cancelling the "where did he go" question is not a reason for the count to move with
    // nothing on the log to say why.
    await page.evaluate(async () => {
      appPrompt = async () => null;
      await deleteInmate(currentRoster.findIndex((r) => r.cell === '1C'));
    });
    await page.waitForTimeout(200);
    t.soft(/INMATE OUT: CHARLIE, MARCUS \(1C\) -- N\/C 2/.test(await last(page)),
      'logged even when nobody says where he went', await last(page));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- What does and does not come off the count ---------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => { sendToRec('1A', 'ALPHA, ANDREW'); });
    await page.waitForTimeout(150);
    t.eq(await page.evaluate(() => floorCount()), 3, 'a man out at rec is still on the floor');

    await page.evaluate(() => {
      lockdowns['1B'] = { name: 'BRAVO, BRENDAN', reason: 'Fighting', sinceMs: Date.now() };
      saveLockdowns();
    });
    t.eq(await page.evaluate(() => floorCount()), 3, 'so is a man locked down');

    // A stale escort for somebody no longer on the roster must not take a body off twice.
    await page.evaluate(() => {
      activeEscorts.push({ id: 99, name: 'GHOST, GARY', cell: '9Z', destination: 'Court', timeOutMs: Date.now() });
      saveActiveEscorts(); filterRoster();
    });
    t.eq(await page.evaluate(() => floorCount()), 3,
      'and an escort left behind for somebody off the roster is not counted against it');
  });

  // Correcting the board is not a movement: no prompts, no log lines, no count churn.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const before = (await events(page)).length;
    await page.evaluate(async () => {
      appConfirm = async () => true; appAlert = async () => {};
      appPrompt = async () => { throw new Error('board fix must not ask where he went'); };
      boardFixMode = true;
      await deleteInmate(0);
    });
    await page.waitForTimeout(200);
    t.eq((await events(page)).length, before, 'fixing the board writes no movement lines');
  });
};
