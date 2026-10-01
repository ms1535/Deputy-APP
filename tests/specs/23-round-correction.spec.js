'use strict';
// "I made an error correcting a round log -- I was trying to do 1106 and accidentally put
//  1156. How should the errors be handled?"
//
// The way a log book handles them: the mistake is not erased, it is corrected, and the page
// shows that a correction happened. The app already moved the round. It did not say so -- the
// entry simply read 1106 afterwards, as though 1156 had never been written -- and anybody
// comparing the app against the book, or reconstructing a timeline months later, would have
// no way to tell an original entry from a corrected one.
//
// And the offer to correct only appeared when the wrong time was LATER than the right one.
// 1156 typed for 1106 was offered; 1106 typed for 1156 was not, and quietly logged a second
// round instead. A typo goes wrong in both directions.

const { withApp } = require('../lib');

// Each example must be in the past. At 10:30-10:50 the two sample start times otherwise
// resolve to different days, so the start-only correction becomes a different round.
const withCorrectionApp = (base, fn) => withApp(base,
  { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    const afternoon = await page.evaluate(() => new Date().setHours(15, 0, 0, 0));
    await page.clock.setFixedTime(new Date(afternoon));
    return fn(page, pageErrors);
  });

const roundAt = (page, start, finish, opts) => page.evaluate(async ({ start, finish, opts }) => {
  document.getElementById('manualStartTimeInput').value = start;
  document.getElementById('manualTimeInput').value = finish;
  document.getElementById('manualReasonInput').value = (opts && opts.reason) || '';
  window.__asked = '';
  appAlert = async () => {};
  // Captures the buttons as well as the message: what a correction will become is now said on
  // the button that does it, which is where somebody deciding is actually looking.
  appConfirm = async (m, title, danger, yes, no) => {
    window.__asked = [m, yes, no].filter(Boolean).join('\n');
    return !(opts && opts.separate);
  };
  await submitManualRound();
  return window.__asked;
}, { start, finish, opts: opts || {} });

const rounds = (page) => page.evaluate(() => log.filter((e) => e.type === 'complete')
  .map((e) => String(new Date(e.time).getHours()).padStart(2, '0')
             + String(new Date(e.time).getMinutes()).padStart(2, '0')).sort());
const events = (page) => page.evaluate(() =>
  log.filter((e) => e.type === 'event').map((e) => e.text));

exports.name = 'correcting a round that went in wrong';

exports.run = async (base, t) => {
  // ---- The wrong time was later than the right one -------------------------------------------
  await withCorrectionApp(base, async (page, pageErrors) => {
    await roundAt(page, '10:30', '11:56');            // meant 11:06
    t.eq((await rounds(page)).join(','), '1156', 'the round goes in as typed');

    const asked = await roundAt(page, '10:30', '11:06');
    t.soft(/already logged as finishing at 11:56/.test(asked),
      'entering the right time offers to correct the wrong one, by name', asked);
    t.soft(/Correct it to 11:06/.test(asked),
      'and says what it will become, on the button that does it', asked);
    t.soft(/A separate round/.test(asked),
      'with the other button naming the other outcome rather than reading Cancel', asked);

    t.eq((await rounds(page)).join(','), '1106', 'one round, at the right time');
    const ev = (await events(page)).join('|');
    t.soft(/ROUND TIME CORRECTED: finish 11:56 -> 11:06/.test(ev),
      'and the log says a correction happened, the way a book would', ev);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The wrong time was earlier -- the direction that used to slip through -----------------
  await withCorrectionApp(base, async (page) => {
    await roundAt(page, '10:30', '11:06');            // meant 11:56
    const asked = await roundAt(page, '10:30', '11:56');
    t.soft(/already logged as finishing at 11:06/.test(asked),
      'a typo the other way round is offered too', asked);
    t.eq((await rounds(page)).join(','), '1156', 'so it corrects rather than logging a second round');
    t.soft(/ROUND TIME CORRECTED: finish 11:06 -> 11:56/.test((await events(page)).join('|')),
      'with the same line in the log');
  });

  // ---- A round genuinely missed hours ago is not a correction ---------------------------------
  await withCorrectionApp(base, async (page) => {
    await roundAt(page, '10:30', '11:06');
    const asked = await roundAt(page, '14:00', '14:40');
    t.eq(asked, '', 'nothing is asked about a round hours away -- it is not a typo');
    t.eq((await rounds(page)).join(','), '1106,1440', 'both rounds are on the log');
    t.soft(!/CORRECTED/.test((await events(page)).join('|')), 'and nothing claims a correction');
  });

  // Close in time, but the deputy says it is a separate round: it is a separate round.
  await withCorrectionApp(base, async (page) => {
    await roundAt(page, '10:30', '11:06');
    await roundAt(page, '11:20', '11:50', { separate: true });
    t.eq((await rounds(page)).join(','), '1106,1150', 'saying Cancel keeps both');
    t.soft(!/CORRECTED/.test((await events(page)).join('|')),
      'and the first round is not recorded as having been corrected');
  });

  // The reason box, when one is typed, rides on the correction line -- that is the initial in
  // the margin, and the only place anybody can say why the time changed.
  await withCorrectionApp(base, async (page) => {
    await roundAt(page, '10:30', '11:56');
    await roundAt(page, '10:30', '11:06', { reason: 'typed 1156 by mistake' });
    t.soft(/ROUND TIME CORRECTED: finish 11:56 -> 11:06 \(typed 1156 by mistake\)/
      .test((await events(page)).join('|')),
      'the reason is on the line', (await events(page)).slice(-1)[0]);
  });

  // A start time moved on its own is a correction too, and says so.
  await withCorrectionApp(base, async (page) => {
    await roundAt(page, '10:30', '11:06');
    await roundAt(page, '10:50', '11:06');
    const ev = (await events(page)).join('|');
    t.soft(/start 10:30 -> 10:50/.test(ev), 'the start time change is named as well', ev);
  });
};
