'use strict';
// A review asked for a startup screen listing everything recovered, with CONTINUE RECOVERED
// SHIFT and START FRESH on it. Most of that is ceremony: the app has already loaded and
// resumed the shift by the time such a screen could appear, so the button would only ask the
// deputy to agree with something that already happened -- and a screen shown on every open
// gets pressed through without being read.
//
// Two states are worth stopping for, because both put something false on the screen that
// staring at it will not fix:
//
//   a round still open after longer than a round takes -- "ACTIVE FLOOR ROUND 8h 14m"
//   a countdown from hours ago -- a clock glowing overdue for a round due before the app opened
//
// And there is deliberately no START FRESH on it. That button wipes a shift; it belongs behind
// its two confirmations, not beside the one pressed every morning without looking.

const { withApp } = require('../lib');

const STATE = (o) => JSON.stringify(Object.assign({
  intervalMinutes: 52, isOnRound: false, deadline: null, roundStartTime: null,
  lastRoundCompleteTime: null, heldOverShiftMs: null, log: [], roundHasTrays: false,
  roundHasMeds: false, roundHasCount: false, isTraysActive: false, isMedsActive: false,
  isCountActive: false, traysAwaitingPickup: false, shiftStartRosterCount: null,
}, o));

const seeded = (state, extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_timer_state_final', ${JSON.stringify(state)});
  ${extra || ''}
`;

const bar = (page) => page.evaluate(() => ({
  shown: document.getElementById('recoveryBar').style.display === 'block',
  text: document.getElementById('recoveryText').textContent,
  summary: document.getElementById('recoverySummary').textContent,
  fix: document.getElementById('recoveryFixBtn').textContent,
  keep: document.getElementById('recoveryKeepBtn').textContent,
}));
const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));

exports.name = 'a shift that came back interrupted';

exports.run = async (base, t) => {
  // ---- Nothing wrong: nothing on screen ----------------------------------------------------
  await withApp(base, {
    init: seeded(STATE({ deadline: Date.now() + 20 * 60000, lastRoundCompleteTime: new Date(Date.now() - 30 * 60000).toISOString() })),
  }, async (page) => {
    t.soft((await bar(page)).shown === false,
      'an ordinary reopen says nothing -- resuming correctly is not news');
  });

  // A round reopened a few minutes in is an ordinary reopen too: somebody reloaded the page
  // while walking, and the app resuming that is exactly right.
  await withApp(base, {
    init: seeded(STATE({ isOnRound: true, roundStartTime: new Date(Date.now() - 6 * 60000).toISOString() })),
  }, async (page) => {
    t.soft((await bar(page)).shown === false, 'nor does a round that has only just started');
  });

  // ---- A round left running ------------------------------------------------------------------
  await withApp(base, {
    init: seeded(
      STATE({ isOnRound: true, roundStartTime: new Date(Date.now() - 8 * 3600000 - 14 * 60000).toISOString(),
              log: [{ type: 'event', text: 'BEGINNING COUNT 41', time: new Date(Date.now() - 9 * 3600000).toISOString() }] }),
      `localStorage.setItem('jail_universal_roster', JSON.stringify([
         { id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
         { id: '2', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] }]));
       localStorage.setItem('jail_asks', JSON.stringify([{ id: 1, cell: '1A', what: 'grievance form', atMs: Date.now() }]));`),
  }, async (page, pageErrors) => {
    const v = await bar(page);
    t.soft(v.shown, 'a round open for eight hours is stopped for');
    t.soft(/left mid-round/.test(v.text), 'and named plainly', v.text);
    t.soft(/8h 14m/.test(v.text), 'with how long it has been open', v.text);
    t.soft(/longer than a round takes/.test(v.text), 'and why that is being mentioned', v.text);

    // The question underneath it all: is my shift still here?
    t.soft(/All still here:/.test(v.summary), 'the bar answers what is being held', v.summary);
    t.soft(/2 on the roster/.test(v.summary) && /1 request waiting/.test(v.summary),
      'counting the things that are actually there', v.summary);
    t.soft(!/0 /.test(v.summary), 'and not listing the things that are not', v.summary);

    t.soft(v.fix === 'Write it up' && v.keep === "It's still running",
      'two ways out, and both of them keep the shift', `${v.fix} / ${v.keep}`);
    t.soft(!/START FRESH|Start Fresh/i.test(v.text + v.fix + v.keep),
      'nothing on it wipes anything');

    // Writing it up hands the round to the manual entry with its real start time in place.
    const wrote = await page.evaluate(async () => {
      appAlert = async (m) => { window.__said = m; };
      await recoveryFix();
      return {
        said: window.__said,
        start: document.getElementById('manualStartTimeInput').value,
        reason: document.getElementById('manualReasonInput').value,
        formOpen: document.getElementById('manualEntryForm').style.display === 'flex',
      };
    });
    t.soft(wrote.formOpen, 'the manual entry opens');
    t.soft(/^\d{2}:\d{2}$/.test(wrote.start), 'with the round\'s real start time already in it', wrote.start);
    t.soft(/App closed mid-round/.test(wrote.reason), 'and a reason nobody has to think up', wrote.reason);
    t.soft(/time you actually got back to the desk/.test(wrote.said),
      'and it says what the app cannot know: when the round ended', wrote.said);
    t.soft((await bar(page)).shown === false, 'and the bar gets out of the way');

    // But opening the box is not writing the round up. Nothing is recorded as answered until
    // the round is actually logged -- otherwise a deputy called away between the two comes
    // back to an app that has quietly stopped mentioning an open round.
    t.soft(await page.evaluate(() => localStorage.getItem('jail_recovery_ack')) === null,
      'nothing is written down as answered just for opening the box');
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderRecoveryBar === 'function');
    await page.waitForTimeout(400);
    t.soft((await bar(page)).shown, 'so reopening the app asks again');

    // Logging the round is what settles it.
    const settled = await page.evaluate(async () => {
      appAlert = async () => {}; appConfirm = async () => true;
      await recoveryFix();
      document.getElementById('manualTimeInput').value = '23:59';
      await submitManualRound();
      return {
        ack: localStorage.getItem('jail_recovery_ack'),
        rounds: log.filter((e) => e.type === 'complete').length,
      };
    });
    t.soft(settled.rounds === 1, 'the round goes on the log', String(settled.rounds));
    t.soft(settled.ack !== null, 'and only then is it recorded as answered', String(settled.ack));

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderRecoveryBar === 'function');
    await page.waitForTimeout(400);
    t.soft((await bar(page)).shown === false, 'and it stops asking');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Shutting the box without logging anything puts the bar back where it was, in the same
  // session -- no reload needed to be reminded of a round nobody wrote up.
  await withApp(base, {
    init: seeded(STATE({ isOnRound: true, roundStartTime: new Date(Date.now() - 5 * 3600000).toISOString() })),
  }, async (page) => {
    await page.evaluate(async () => { appAlert = async () => {}; await recoveryFix(); });
    t.soft((await bar(page)).shown === false, 'out of the way while the box is open');
    await page.click('#manualEntryToggle');
    await page.waitForTimeout(200);
    t.soft((await bar(page)).shown, 'and back the moment the box is shut with nothing logged');
  });

  // Saying it is still running is a real answer, and goes on the log as one.
  await withApp(base, {
    init: seeded(STATE({ isOnRound: true, roundStartTime: new Date(Date.now() - 3 * 3600000).toISOString() })),
  }, async (page) => {
    await page.evaluate(() => recoveryKeep());
    t.soft((await bar(page)).shown === false, 'the bar goes');
    t.soft(await page.evaluate(() => isOnRound === true), 'and the round is left running');
    t.soft(/ROUND CONFIRMED STILL RUNNING ON REOPEN/.test((await events(page)).join('|')),
      'with the log saying somebody was asked and answered', (await events(page)).slice(-1)[0]);
  });

  // ---- A countdown from an earlier shift -----------------------------------------------------
  await withApp(base, {
    init: seeded(
      STATE({ deadline: Date.now() - 9 * 3600000,
              lastRoundCompleteTime: new Date(Date.now() - 10 * 3600000).toISOString() }),
      `localStorage.setItem('jail_universal_roster', JSON.stringify([{ id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }]));`),
  }, async (page, pageErrors) => {
    let v = await bar(page);
    t.soft(v.shown, 'a countdown nine hours overdue is stopped for');
    t.soft(/due before this app was opened/.test(v.text), 'and explained as what it is', v.text);
    t.soft(v.fix === 'Stand the timer down' && v.keep === 'Keep counting',
      'with the two answers that apply here', `${v.fix} / ${v.keep}`);

    const after = await page.evaluate(async () => {
      appAlert = async (m) => { window.__said = m; };
      await recoveryFix();
      return {
        said: window.__said,
        deadline, isOnRound,
        roster: currentRoster.length,
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(after.deadline === null && after.isOnRound === false, 'standing it down stops the countdown');
    t.eq(after.roster, 1, 'and touches nothing else -- the roster is still there');
    t.soft(/TIMER STOOD DOWN ON REOPEN/.test(after.events.join('|')),
      'the log says what was done and why', after.events.slice(-1)[0]);
    t.soft(/roster, log and sheets kept/.test(after.events.join('|')),
      'including what was deliberately not touched');
    t.soft(/Nothing else was touched/.test(after.said), 'and so does the message', after.said);
    t.soft((await bar(page)).shown === false, 'the bar goes');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Asked once ------------------------------------------------------------------------------
  // Reloading the page must not re-ask about the same round. Somebody who said "it's still
  // running" and then reloaded is not asking to be asked again.
  await withApp(base, {
    init: seeded(STATE({ isOnRound: true, roundStartTime: new Date(Date.now() - 3 * 3600000).toISOString() })),
  }, async (page) => {
    t.soft((await bar(page)).shown, 'asked the first time');
    await page.evaluate(() => recoveryKeep());
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderRecoveryBar === 'function');
    await page.waitForTimeout(400);
    t.soft((await bar(page)).shown === false, 'and not again for the same round after a reload');
  });
};
