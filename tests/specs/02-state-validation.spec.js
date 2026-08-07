'use strict';
// Saved state is JSON, and JSON that parses is not the same as state that makes sense. A round
// marked running with no start time made tick() call null.getTime() every second: the app
// looked completely normal, and pressing START FIRST ROUND did nothing at all, silently, for
// the rest of the shift.
//
// This has been reverted once by an outside edit.

const { withApp } = require('../lib');

const seed = (state) => `localStorage.setItem('jail_timer_state_final', ${JSON.stringify(JSON.stringify(state))});`;

const BAD = [
  ['round running, no start time', { isOnRound: true, roundStartTime: null }],
  ['start time is gibberish', { isOnRound: true, roundStartTime: 'not a date' }],
  ['log is not an array', { log: { type: 'start' } }],
  ['interval is absurd', { intervalMinutes: 999999 }],
  ['interval is a word', { intervalMinutes: 'fifty-two' }],
  ['interval is zero', { intervalMinutes: 0 }],
  ['deadline is a string', { deadline: 'soon' }],
  ['state is an array', [1, 2, 3]],
  ['state is a number', 42],
  ['flags are strings', { isOnRound: 'false', roundHasTrays: 'no', traysAwaitingPickup: 'x' }],
  ['roster count is negative', { shiftStartRosterCount: -7 }],
];

exports.name = 'a nonsense saved state cannot break the timer';

exports.run = async (base, t) => {
  for (const [label, state] of BAD) {
    await withApp(base, { init: seed(state) }, async (page, pageErrors) => {
      await page.evaluate(() => startTicker());
      await page.waitForTimeout(2600);
      const v = await page.evaluate(() => ({
        onRound: isOnRound,
        hasStart: !!roundStartTime,
        iv: intervalMinutes,
        logIsArray: Array.isArray(log),
      }));
      const thrown = pageErrors.filter((e) => /Cannot read|getTime|is not a function/.test(e));
      t.soft(thrown.length === 0, `${label}: nothing throws`, thrown[0]);
      t.soft(!v.onRound || v.hasStart, `${label}: no round running without a start time`);
      t.soft(v.iv >= 1 && v.iv <= 240, `${label}: interval stays in range`, `got ${v.iv}`);
      t.soft(v.logIsArray, `${label}: log is an array`);
    });
  }

  // Junk log lines are dropped, not carried as entries nobody can date.
  await withApp(base, {
    init: seed({ log: [
      { type: 'start', time: 'nope' }, null, 'text',
      { type: 'event', text: 'GOOD ONE', time: new Date().toISOString() },
    ] }),
  }, async (page) => {
    const v = await page.evaluate(() => ({
      n: log.length,
      allDated: log.every((e) => e.time instanceof Date && !isNaN(e.time)),
    }));
    t.soft(v.n === 1, 'undatable log lines are dropped', `kept ${v.n}`);
    t.soft(v.allDated, 'every surviving log line has a real date');
  });

  // A good state has to survive untouched -- validation that quietly eats real work is worse
  // than no validation.
  const when = new Date(Date.now() - 5 * 60000).toISOString();
  await withApp(base, {
    init: seed({
      intervalMinutes: 45, isOnRound: true, roundStartTime: when, deadline: Date.now() + 600000,
      lastRoundCompleteTime: when, roundHasCount: true, shiftStartRosterCount: 38,
      log: [{ type: 'start', time: when }, { type: 'event', text: 'MED PASS COMPLETED', time: when }],
    }),
  }, async (page) => {
    const v = await page.evaluate(() => ({
      iv: intervalMinutes, onRound: isOnRound, start: roundStartTime && roundStartTime.toISOString(),
      cnt: shiftStartRosterCount, n: log.length, hadCount: roundHasCount,
    }));
    t.soft(v.iv === 45, 'good state: interval kept', `got ${v.iv}`);
    t.soft(v.onRound === true, 'good state: round still running');
    t.soft(v.start === when, 'good state: start time exact', `got ${v.start}`);
    t.soft(v.cnt === 38, 'good state: beginning count kept');
    t.soft(v.n === 2, 'good state: both log lines kept');
    t.soft(v.hadCount === true, 'good state: COUNT flag kept');
  });

  // ---- "Saved locally" has to survive the page being reopened -----------------------------
  // The timestamp lived in memory, so every reopen reported "not yet" on the one line whose
  // job is to say whether the work is safe -- at exactly the moment somebody wants telling
  // that it is. Nothing was lost; the line was simply wrong about it.
  await withApp(base, {
    init: `localStorage.setItem('jail_last_local_save', String(Date.now() - 20 * 60000));`,
  }, async (page) => {
    const health = await page.evaluate(() => ({
      ms: lastLocalSaveMs,
      text: document.getElementById('dataHealth').textContent,
    }));
    t.soft(health.ms > 0, 'the last local save is remembered across a reopen');
    t.soft(!/Saved locally not yet/.test(health.text),
      'so the health line does not claim nothing has been saved', health.text);
    t.soft(/Saved locally \d/.test(health.text), 'it names the time', health.text);
  });

  // A time from a broken or hostile save is not shown at all.
  await withApp(base, {
    init: `localStorage.setItem('jail_last_local_save', String(Date.now() + 86400000));`,
  }, async (page) => {
    const text = await page.evaluate(() => document.getElementById('dataHealth').textContent);
    t.soft(/not yet/.test(text), 'a save time in the future is ignored rather than displayed', text);
  });

  await withApp(base, { init: `localStorage.setItem('jail_last_local_save', 'yesterday');` },
    async (page, pageErrors) => {
      const text = await page.evaluate(() => document.getElementById('dataHealth').textContent);
      t.soft(/not yet/.test(text), 'and so is one that is not a number', text);
      t.soft(pageErrors.length === 0, 'without throwing on the way in', pageErrors[0]);
    });
};
