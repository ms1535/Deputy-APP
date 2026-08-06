'use strict';
// "Can it also be made to say 0 rounds left and stop counting when we've completed enough for
//  our shift?"
//
// It could not. The rounds-left line divided the time to shift end by the interval -- an
// estimate of a number the app already knew exactly -- and when the shift end passed, the line
// simply disappeared. Meanwhile the countdown kept demanding a round, in red, on the one part
// of the screen that means "get up", for a round that belonged to the oncoming shift.
//
// A shift's rounds are done when the next one falls after the shift ends. That round is the
// relief's, and this shift is not late for it.
//
// What must not happen is this reading as "the post is finished". The round is still coming.
// If the relief is late somebody still has to walk it, which is what the note underneath says
// and why the clock keeps showing when it is due rather than going blank.

const { withApp } = require('../lib');

// A post part way through a shift: 52-minute rounds, shift ending at a set time, and the last
// round completed `minsAgo` minutes ago.
const POST = ({ endsInMins, lastRoundMinsAgo }) => {
  const end = new Date(Date.now() + endsInMins * 60000);
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  document.getElementById('shiftEndInput').value = hhmm(end);
  document.getElementById('shiftStartInput').value = hhmm(new Date(end.getTime() - 8 * 3600000));
  intervalMinutes = 52;
  isOnRound = false;
  lastRoundCompleteTime = new Date(Date.now() - lastRoundMinsAgo * 60000);
  deadline = lastRoundCompleteTime.getTime() + 52 * 60000;
  heldOverShiftMs = null;
  tick();
};

const view = (page) => page.evaluate(() => ({
  left: roundsLeftInShift(),
  line: document.getElementById('roundsRemaining').textContent,
  lineShown: document.getElementById('roundsRemaining').style.display !== 'none',
  done: document.getElementById('roundsRemaining').classList.contains('done'),
  held: timerHeld(),
  status: document.getElementById('statusLabel').textContent,
  clock: document.getElementById('clockDisplay').textContent,
  clockClass: document.getElementById('clockDisplay').className,
  note: document.getElementById('shiftHeldNote').style.display === 'block'
    ? document.getElementById('shiftHeldText').textContent : '',
}));

exports.name = 'rounds left in the shift, and nought when there are none';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    // Two hours to go, last round 10 minutes ago. The next is due in 42 minutes and the one
    // after that at 94 -- both inside the shift. A third would land at 146, past the end.
    await page.evaluate(POST, { endsInMins: 120, lastRoundMinsAgo: 10 });
    let v = await view(page);
    t.eq(v.left, 2, 'two rounds still owed with two hours to go');
    t.soft(/2 rounds left in shift/.test(v.line), 'and the line says so exactly, not "~2"', v.line);
    t.soft(!v.done && !v.held, 'nothing is held while rounds are owed');
    t.soft(/COUNTDOWN/.test(v.status), 'the clock is still counting one down', v.status);

    // The last round of the shift: the next deadline lands after the shift ends.
    await page.evaluate(POST, { endsInMins: 20, lastRoundMinsAgo: 10 });
    v = await view(page);
    t.eq(v.left, 0, 'once the next round falls past the shift end, none are owed');
    t.soft(v.lineShown, 'the line is still on screen -- it used to vanish, which reads as a fault');
    t.soft(/^0 rounds left this shift/.test(v.line), 'and it says nought out loud', v.line);
    t.soft(/the next one is due \d/.test(v.line), 'with when the next one is due', v.line);
    t.soft(v.done, 'marked as the good news it is');

    t.soft(v.held, 'and the timer is held');
    t.soft(/ROUNDS DONE — TIMER HELD/.test(v.status),
      'the clock says rounds done, not SHIFT COMPLETE -- the shift is not over yet', v.status);
    t.soft(/clock held/.test(v.clockClass), 'shown quietly rather than counting down at the deputy');
    t.soft(!/over|warn/.test(v.clockClass), 'never as overdue, because nobody is overdue');

    // The part that must not be lost: the round is still coming.
    t.soft(/next round is due in about \d+ min and belongs to the next shift/.test(v.note),
      'the note still says whose round it is and when', v.note);
    t.soft(/after your shift ends at/.test(v.note),
      'worded for a shift that has not ended yet', v.note);
    t.soft(!/Shift ended at/.test(v.note), 'and not for one that has', v.note);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- A late relief is still somebody's problem ------------------------------------------
  // The deadline that was held is now past, and the shift end with it -- nobody has picked the
  // post up. This is the state the held note exists for, and it must not go quiet.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(POST, { endsInMins: -10, lastRoundMinsAgo: 58 });
    const v = await view(page);
    t.soft(/ROUND NOW DUE/.test(v.status), 'an overdue round is said plainly', v.status);
    t.soft(/is OVERDUE by 6 min and nobody has taken the timer/.test(v.note),
      'and the note names it, so a late relief is not silence', v.note);
    t.soft(/this round still has to be walked/.test(v.note), 'with what to do about it', v.note);
    t.soft(/Still at the desk\?/.test(v.note), 'and asks the one question that resolves it', v.note);
  });

  // ---- Holding the post past your shift puts the rounds back --------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(POST, { endsInMins: 20, lastRoundMinsAgo: 10 });
    t.soft((await view(page)).held, 'held to begin with');
    await page.evaluate(() => { resumeAfterShiftEnd(); tick(); });
    const v = await view(page);
    t.soft(!v.held, 'staying on puts the timer back');
    t.soft(/COUNTDOWN|OVERDUE/.test(v.status), 'counting properly again', v.status);
    // Not nought: the deputy has just said they are still walking them. There is no end to count to
    // any more, so the honest answer is to stop answering rather than to say none are owed.
    t.soft(v.left === null, 'and it stops claiming a number it no longer knows', String(v.left));
    t.soft(!v.lineShown, 'so the line comes off rather than reading 0');
  });

  // ---- Out on a round, and no shift end set --------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(POST, { endsInMins: 20, lastRoundMinsAgo: 10 });
    await page.evaluate(() => { isOnRound = true; roundStartTime = new Date(); tick(); });
    t.soft(!(await view(page)).held,
      'a round being walked is never held, whatever the clock says');

    await page.evaluate(() => {
      isOnRound = false;
      document.getElementById('shiftEndInput').value = '';
      tick();
    });
    const v = await view(page);
    t.soft(v.left === null, 'with no shift end there is nothing to count towards');
    t.soft(!v.lineShown, 'so the line stays off');
  });
};
