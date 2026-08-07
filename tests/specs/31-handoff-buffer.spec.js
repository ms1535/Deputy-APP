'use strict';
// From a screenshot taken at the desk: "2 rounds left in shift" in the clock panel, and at the
// same moment, underneath it:
//
//   "At your shift end (15:00), a round would already be overdue by handoff.
//    Get one in before you leave."
//
// Both cannot be right. Two rounds still to walk is a shift on track; a round overdue at
// handoff is a shift about to hand over late. The count was correct and the banner was wrong.
//
// It measured from the last round ALREADY WALKED:
//
//   elapsedAtEndMin = shiftEnd - lastRoundCompleteTime
//   bufferLeftMin   = intervalMinutes - elapsedAtEndMin
//
// At 13:21, with the last round finished 12:34 and the shift ending 15:00, that is 52 - 146 =
// -94 minutes, so it took the "already overdue" branch. But of course it did -- the deputy is
// going to walk two more rounds first. The sum ignores every round still to come, so it goes
// negative the moment the shift end is more than one interval past the last round, which is
// most of the shift. A banner that is up all afternoon is not read at the one moment it means
// something.
//
// What the next deputy actually inherits is the time left on the timer at handoff, assuming
// this shift walks the rounds that fall due before it ends. That is a number between nought
// and one interval, and it is worth saying only when it is small AND there is still time to
// do something about it.

const { withApp } = require('../lib');

// Puts the app in a known place mid-shift: shift ending at a set time, a round finished
// `lastRoundMinsAgo` ago, and the countdown running from it.
const POST = ({ endsInMins, lastRoundMinsAgo, interval }) => {
  const end = new Date(Date.now() + endsInMins * 60000);
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  document.getElementById('shiftEndInput').value = hhmm(end);
  document.getElementById('shiftStartInput').value = hhmm(new Date(end.getTime() - 8 * 3600000));
  intervalMinutes = interval || 52;
  isOnRound = false;
  lastRoundCompleteTime = new Date(Date.now() - lastRoundMinsAgo * 60000);
  deadline = lastRoundCompleteTime.getTime() + intervalMinutes * 60000;
  heldOverShiftMs = null;
  tick();
  updateShiftEndAlert();
};

const view = (page) => page.evaluate(() => ({
  left: roundsLeftInShift(),
  rounds: document.getElementById('roundsRemaining').textContent,
  alertShown: document.getElementById('shiftEndAlert').style.display === 'block',
  alertText: document.getElementById('shiftEndAlert').textContent,
  atHandoff: typeof timerLeftAtHandoff === 'function' ? timerLeftAtHandoff() : 'missing',
}));

exports.name = 'what the next deputy inherits on the timer';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    // ---- The screenshot ---------------------------------------------------------------------
    // 13:21. Shift ends 15:00 (99 minutes off). Last round back at the desk 12:34 (47 minutes
    // ago). 52-minute rounds, so the next is due 13:26 and the one after 14:18 -- two more,
    // both inside the shift.
    await page.evaluate(POST, { endsInMins: 99, lastRoundMinsAgo: 47, interval: 52 });
    let v = await view(page);

    t.eq(v.left, 2, 'two rounds left, which is what the screenshot said and it was right');
    t.soft(/2 rounds left in shift/.test(v.rounds), 'and the clock panel says so', v.rounds);

    t.soft(!v.alertShown,
      'and nothing underneath it contradicts that -- there are two rounds still to walk',
      v.alertText);
    t.soft(!/already be overdue/.test(v.alertShown ? v.alertText : ''),
      'in particular, not "a round would already be overdue by handoff"', v.alertText);

    // The number the banner should have been reasoning about all along: walk both rounds, the
    // second lands 14:18, the next is due 15:10, so the relief sits down with ~10 minutes.
    t.soft(v.atHandoff !== 'missing', 'the app can say what the relief inherits');
    t.soft(Math.abs(v.atHandoff - 10) < 2,
      'about ten minutes on the timer at handoff, counting the rounds still to come',
      String(v.atHandoff));

    // ---- Late in the shift, where the nudge is actually actionable ---------------------------
    // 20 minutes to go, last round 47 ago. Next due in 5 min, then 15:05 -- past the end. So
    // this is the last round of the shift, and after it the relief gets ~47 minutes: plenty.
    await page.evaluate(POST, { endsInMins: 20, lastRoundMinsAgo: 47, interval: 52 });
    v = await view(page);
    t.soft(!v.alertShown, 'a last round that leaves the relief a full timer says nothing',
      v.alertText);

    // Now the case the banner exists for: the last round of the shift falls early enough that
    // the relief inherits almost nothing.
    await page.evaluate(POST, { endsInMins: 45, lastRoundMinsAgo: 50, interval: 52 });
    v = await view(page);
    t.eq(v.left, 1, 'one round left');
    t.soft(v.alertShown, 'and this time the deputy is nudged', v.alertText);
    t.soft(/next deputy/.test(v.alertText) || /hands the next shift/.test(v.alertText),
      'about what the relief inherits', v.alertText);
    t.soft(/\d+ min/.test(v.alertText), 'with the number on it', v.alertText);
    t.soft(!/already be overdue/.test(v.alertText),
      'and not as an accusation of being late, because nobody is late', v.alertText);
    t.soft(/one more/i.test(v.alertText), 'with the thing that would fix it', v.alertText);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- It stays quiet where it should ---------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    // Start of shift, hours to go: nothing to say, whatever the arithmetic from the last round.
    await page.evaluate(POST, { endsInMins: 400, lastRoundMinsAgo: 10, interval: 52 });
    let v = await view(page);
    t.soft(!v.alertShown, 'nothing at the start of a shift', v.alertText);

    // Out on a round: the deputy is walking one, so telling them to walk one is noise.
    await page.evaluate(POST, { endsInMins: 45, lastRoundMinsAgo: 50, interval: 52 });
    await page.evaluate(() => { isOnRound = true; roundStartTime = new Date(); updateShiftEndAlert(); });
    v = await view(page);
    t.soft(!v.alertShown, 'and nothing while a round is being walked', v.alertText);

    // Long after the shift ended, it goes away rather than nagging whoever is still sitting there.
    await page.evaluate(POST, { endsInMins: -30, lastRoundMinsAgo: 50, interval: 52 });
    v = await view(page);
    t.soft(!v.alertShown, 'and nothing half an hour after the shift ended', v.alertText);
  });

  // ---- The arithmetic, on its own -------------------------------------------------------------
  // A shift always hands over with somewhere between nought and one interval on the clock.
  // Anything outside that means the sum has stopped describing reality.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const spread = await page.evaluate(() => {
      const out = [];
      for (let mins = 5; mins <= 300; mins += 7) {
        const end = new Date(Date.now() + mins * 60000);
        document.getElementById('shiftEndInput').value =
          String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0');
        intervalMinutes = 52;
        lastRoundCompleteTime = new Date(Date.now() - 20 * 60000);
        deadline = lastRoundCompleteTime.getTime() + 52 * 60000;
        heldOverShiftMs = null;
        out.push(timerLeftAtHandoff());
      }
      return out;
    });
    // Only the end time is set here, with no shift start -- a real configuration, and the one
    // where a time later than now can still resolve to earlier today. The answer then is not a
    // number at all: a handoff already past is not one anybody gets handed a timer at.
    t.soft(spread.every((n) => n === null || (n >= 0 && n < 52)),
      'the time inherited is either between nought and one full interval, or no answer at all',
      JSON.stringify(spread.filter((n) => n !== null && (n < 0 || n >= 52)).slice(0, 5)));
    t.soft(spread.some((n) => n !== null && n > 0),
      'and it is a real number for the ordinary case rather than null throughout',
      JSON.stringify(spread.slice(0, 6)));
  });
};
