'use strict';
// Consecutive days on a post that wears people down.
//
// This decides nothing and blocks nothing. It puts a line on the daily screen so the supervisor
// notices a run before the deputy does, and the count comes off the schedule that is already
// there rather than a tally somebody has to keep -- a hand-kept tally stops being true in about
// a fortnight, which is exactly how long these runs take to build up.
//
// The two things that would make it useless:
//
//   * Counting days served instead of days since a let-up. A break is a break, whether it is
//     their days off, leave, or a day on a quieter post. Miss that and every long-serving
//     deputy is permanently flagged, and a permanent warning is one nobody reads.
//   * Treating a day off as anything other than a break. Nobody may be called in on their own
//     day off here, so a day off is always a day off -- there is no "but they came in on
//     overtime" case to handle, and a run can never reach across one.

const { withApp, seed } = require('../lib');

exports.name = 'a run of days on a hard post gets flagged, and a break resets it';

// 2026-08-10 Mon .. 2026-08-16 Sun. S/S is off Saturday and Sunday, so a run can be built
// across a working week without tripping over the rotation.
const day = (n) => '2026-08-' + String(n).padStart(2, '0');

const roster = (extra) => Object.assign({
  posts: [
    { name: 'Hospital Watch', min: 1, highStress: true },
    { name: 'JK-B1', min: 1 },
  ],
  deputies: [{ name: 'ALPHA', group: 'S/S', post: 'Hospital Watch' }],
}, extra || {});

const burnoutOn = (page, date) => page.evaluate((d) =>
  buildDay(d, state.shifts[0].id).burnout.map((b) => ({
    name: b.dep.name, post: b.post.name, days: b.days,
  })), date);

exports.run = async (base, t) => {
  // ---- a run builds up, and the fourth day is the one that says so ----------------------
  await withApp(base, { init: seed(roster()) }, async (page, pageErrors) => {
    const d1 = await burnoutOn(page, day(10));   // Monday, first day of the run
    t.soft(d1.length === 0, 'the first day is not a warning', JSON.stringify(d1));

    const d3 = await burnoutOn(page, day(12));
    t.soft(d3.length === 0, 'nor the third', JSON.stringify(d3));

    const d4 = await burnoutOn(page, day(13));
    t.soft(d4.length === 1, 'the fourth day in a row is', JSON.stringify(d4));
    t.softEq((d4[0] || {}).days, 4, 'counted as day four');
    t.softEq((d4[0] || {}).name, 'ALPHA', 'and it names them');
    t.softEq((d4[0] || {}).post, 'Hospital Watch', 'and the post');

    const d5 = await burnoutOn(page, day(14));
    t.softEq((d5[0] || {}).days, 5, 'and it keeps counting');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- their days off reset it -----------------------------------------------------------
  // ALPHA is off Saturday and Sunday. Monday is day one again, not day six.
  await withApp(base, { init: seed(roster()) }, async (page) => {
    const mon = await burnoutOn(page, day(17));
    t.soft(mon.length === 0,
      'a weekend off resets the run -- what matters is time since the last let-up, not days served',
      JSON.stringify(mon));
  });

  // ---- so does a day on a quieter post ----------------------------------------------------
  await withApp(base, {
    init: seed(roster({
      // Wednesday spent on an ordinary post, in the middle of what would be a long run.
      days: { [day(12)]: { moves: { ALPHA: 'JK-B1' } } },
    })),
  }, async (page) => {
    const after = await burnoutOn(page, day(14));
    t.soft(after.length === 0, 'a day on a quieter post breaks the run', JSON.stringify(after));
    const later = await burnoutOn(page, day(16));
    t.soft(later.length === 0, 'and the count restarts from the day after it',
      JSON.stringify(later));
  });

  // ---- leave resets it too -----------------------------------------------------------------
  await withApp(base, {
    init: seed(roster({ leave: [{ name: 'ALPHA', type: 'SK8', start: day(12), end: day(12) }] })),
  }, async (page) => {
    const after = await burnoutOn(page, day(14));
    t.soft(after.length === 0, 'a day of leave breaks the run', JSON.stringify(after));
  });

  // ---- but a part day does not -------------------------------------------------------------
  // They stood the post for most of the shift; that is not a let-up.
  await withApp(base, {
    init: seed(roster({
      leave: [{ name: 'ALPHA', type: 'CU2', start: day(12), end: day(12), hours: 2 }],
    })),
  }, async (page) => {
    const after = await burnoutOn(page, day(13));
    t.soft(after.length === 1, 'two hours off is not a break in the run', JSON.stringify(after));
  });

  // ---- a day off always breaks the run -------------------------------------------------------
  // Nobody may be called in on their own day off to work any shift. So even with overtime
  // recorded against those days -- which should not happen, and would be a mistake if it did --
  // the rest days still break the run rather than carrying it across.
  await withApp(base, {
    init: seed(roster({
      otLog: [
        { name: 'ALPHA', post: 'Hospital Watch', date: day(15), result: 'accepted' },
        { name: 'ALPHA', post: 'Hospital Watch', date: day(16), result: 'accepted' },
      ],
    })),
  }, async (page) => {
    const mon = await burnoutOn(page, day(17));
    t.soft(mon.length === 0,
      'a day off is a day off, and the run starts again on the Monday', JSON.stringify(mon));
  });

  // ---- a post nobody has marked is never flagged --------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'JK-B1', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'S/S', post: 'JK-B1' }],
    }),
  }, async (page) => {
    const out = await burnoutOn(page, day(14));
    t.soft(out.length === 0,
      'nothing guesses which posts are hard -- a post is high-stress because the office says so',
      JSON.stringify(out));
  });

  // ---- the toggle, and that it survives a save ------------------------------------------------
  await withApp(base, { init: seed(roster()) }, async (page) => {
    await page.evaluate(() => { showTab('posts'); });
    await page.waitForTimeout(200);
    const before = await page.evaluate(() =>
      state.posts.find((p) => p.name === 'JK-B1').highStress);
    t.soft(before === false, 'an ordinary post starts unticked');

    await page.evaluate(() => {
      editPostHighStress(state.posts.find((p) => p.name === 'JK-B1').id, true);
    });
    const stored = await page.evaluate(() =>
      (JSON.parse(localStorage.getItem('sm_state')).posts.find((p) => p.name === 'JK-B1') || {}).highStress);
    t.soft(stored === true, 'ticking it is written to storage, not just to the screen',
      String(stored));

    const kept = await page.evaluate(() =>
      (validate(JSON.parse(localStorage.getItem('sm_state'))).posts.find((p) => p.name === 'JK-B1') || {}).highStress);
    t.soft(kept === true, 'and it survives being loaded back', String(kept));
  });

  // ---- the banner a supervisor actually sees ---------------------------------------------------
  await withApp(base, { init: seed(roster()) }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, day(13));
    await page.waitForTimeout(200);
    const text = await page.evaluate(() =>
      document.getElementById('pane-today').textContent.replace(/\s+/g, ' '));
    t.soft(/ALPHA is on day 4 in a row on Hospital Watch/.test(text),
      'the daily screen says who, how long, and where', text.slice(0, 200));
    t.soft(/rotation/i.test(text),
      'and frames it as something to consider rather than something wrong', text.slice(0, 200));
  });
};
