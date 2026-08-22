'use strict';
// Overtime from an adjacent company is four hours, not eight.
//
// A Company works the whole shift. The company before it can hold over for the first half, and
// the company after it can come in early for the second. That is why every overtime assignment
// records an hours range, and why the range is fixed for an adjacent company and only offered as
// a choice to the overtime pool, who can work the lot.
//
// The board did not know any of that. It counted bodies: one deputy from B Company accepted, the
// headcount reached the minimum, and the post stopped being short -- while nobody at all was on
// it for the first four hours. The paperwork was right, because the hours print on the sheet.
// The arithmetic was wrong, and the arithmetic is what a supervisor reads when deciding whether
// they still need to ring somebody.
//
// Found in testing: B Company filled 1100-1500 and there was no longer anywhere for the C Company
// deputy to be put, even though the first half of the shift was bare.
//
// The names here are invented.

const { withApp, seed } = require('../lib');

const SAT = '2026-08-22';

// Order matters: C is before A, B is after. So C holds over into the first half and B comes in
// early for the second, which is what allowedOvertimeHours works out from the shift order.
const jail = seed({
  shifts: ['C Company', 'A Company', 'B Company'],
  posts: [{ name: 'JK-B3', min: 1 }],
  deputies: [
    // A Company's own body for the post, off today, which is what makes the hole.
    { name: 'ALPHA', group: 'F/S', post: 'JK-B3', shift: 1, slot: 1 },
    { name: 'BOBB', group: 'M/T', shift: 0, slot: 2, certified: true },
    { name: 'SMITH', group: 'M/T', shift: 2, slot: 3, certified: true },
  ],
});

// The two halves are worked out per shift from the shift order and whatever hours the office has
// set, so a spec that hardcodes 0700-1100 is testing its own guess. Ask the app.
const halves = (page) => page.evaluate(() => overtimeHalfLabels(current.shiftId));

const takeOT = (page, who, hours) => page.evaluate(([n, h]) => {
  const d = state.deputies.find((x) => x.name === n);
  state.otLog.push({ id: 'ot-' + n, date: current.date, shiftId: current.shiftId,
    deputyId: d.id, postId: state.posts.find((p) => p.name === 'JK-B3').id,
    result: 'accepted', hours: h, projectCode: 'TEST', printProjectCode: false,
    at: new Date().toISOString() });
}, [who, hours]);

const post = (page) => page.evaluate(() => {
  const day = buildDay(current.date, current.shiftId);
  const b = day.byPost.find((x) => x.post.name === 'JK-B3');
  return { required: b.required, filled: b.filled, bodies: b.bodies, gap: b.gap,
           shortHalves: b.shortHalves, partHalf: b.partHalf,
           stillListed: day.gaps.some((g) => g.post.name === 'JK-B3') };
});

exports.name = 'an adjacent company covers half a shift, and the other half is still short';

exports.run = async (base, t) => {
  await withApp(base, { init: jail }, async (page, pageErrors) => {
    await page.evaluate((d) => {
      current.date = d;
      current.shiftId = state.shifts.find((s) => s.name === 'A Company').id;
    }, SAT);

    const [firstHalf, secondHalf] = await halves(page);
    const bare = await post(page);
    t.softEq(bare.gap, 1, 'the post starts short, with its own deputy off');
    t.softEq(bare.shortHalves.length, 2, 'and short for both halves of the shift',
      JSON.stringify(bare.shortHalves));
    t.softEq(bare.partHalf, '',
      'a post nobody has touched is not described by one half -- it is short all day');

    // B Company comes in early and takes the second half. This is the exact case from testing.
    await takeOT(page, 'SMITH', secondHalf);
    const half = await post(page);

    t.softEq(half.bodies, 1, 'somebody is now on the post');
    t.softEq(half.filled, 0, 'but it is not covered, because nobody is on it for the first half');
    t.softEq(half.gap, 1, 'so it is still short 1');
    t.soft(half.stillListed, 'and still listed as a shortage to cover, which is the whole point');
    t.softEq(half.partHalf, firstHalf,
      'named by the half that is actually open, so the supervisor rings the right person',
      JSON.stringify(half.shortHalves));

    // ---- and the list offers the person who can work that half ---------------------------------
    const who = await page.evaluate(() => {
      const p = state.posts.find((x) => x.name === 'JK-B3');
      return otCandidates(current.date, current.shiftId, p.id)
        .map((c) => c.dep.name + ' | ' + (c.blocked || 'free') + ' | ' + c.allowedHours);
    });

    const bobb = who.find((x) => /^BOBB/.test(x));
    t.soft(bobb && /free/.test(bobb),
      'the deputy who can work the open half is offered', JSON.stringify(who));
    t.soft(bobb && bobb.indexOf(firstHalf) >= 0,
      'for the hours they can actually work', bobb + ' / open half ' + firstHalf);

    // ---- and says why the other one cannot help ------------------------------------------------
    // SMITH is already on it. Without a reason on the row, "why is he not on the list" has no
    // answer, and that question is the one that gets asked out loud.
    const smith = who.find((x) => /^SMITH/.test(x));
    t.soft(smith && !/\| free/.test(smith),
      'the one who already took the other half is not offered again', String(smith));

    // ---- both halves covered is covered --------------------------------------------------------
    await takeOT(page, 'BOBB', firstHalf);
    const whole = await post(page);
    t.softEq(whole.filled, 1, 'two four-hour covers make one covered post');
    t.softEq(whole.gap, 0, 'and the shortage is gone');
    t.soft(!whole.stillListed, 'so it drops off the list of things to fill');
    t.softEq(whole.shortHalves.length, 0, 'with neither half outstanding');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the overtime pool can work the whole shift ------------------------------------------------
  // Their hours are a choice rather than a fixture, so an hours value that is not one of this
  // shift's halves must not be read as covering neither. It covers the lot.
  await withApp(base, { init: jail }, async (page, pageErrors) => {
    const out = await page.evaluate((d) => {
      current.date = d;
      current.shiftId = state.shifts.find((s) => s.name === 'A Company').id;
      const dep = state.deputies.find((x) => x.name === 'BOBB');
      state.otLog.push({ id: 'ot-pool', date: d, shiftId: current.shiftId, deputyId: dep.id,
        postId: state.posts.find((p) => p.name === 'JK-B3').id, result: 'accepted',
        // Neither of this shift's halves: a full-shift range from the overtime pool.
        hours: 'all day', projectCode: 'TEST', printProjectCode: false,
        at: new Date().toISOString() });
      const b = buildDay(d, current.shiftId).byPost.find((x) => x.post.name === 'JK-B3');
      return { filled: b.filled, gap: b.gap };
    }, SAT);
    t.softEq(out.filled, 1, 'a full-shift cover covers the full shift');
    t.softEq(out.gap, 0, 'and closes the hole outright');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
