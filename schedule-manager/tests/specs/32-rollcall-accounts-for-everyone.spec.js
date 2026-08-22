'use strict';
// The failure this is here to stop: a supervisor prints the sheet by name, reads it out, and two
// deputies are stood there whose names were never called. They have no post list with them and no
// computer in the corridor, so there is nothing in the room that can say why those two are not on
// it, or what is uncovered that they could be put on.
//
// A name can be missing from the read-out for three reasons, and only one of them was printed:
//
//   on leave      the app was told they are off. Was already at the foot.
//   on days off   their rotation has them off. Was on NO sheet in roll call mode.
//   not on this roster at all -- a transfer, somebody loaned in from another company, or a
//                 starter nobody has added yet. Cannot be printed, by definition.
//
// So the foot names everybody on the roster in one of the first two states. That is what turns
// the third into a usable answer instead of a mystery: if a deputy is not read out AND not at the
// foot, they are not on this company's roster, and that is something a supervisor can act on
// standing where they are.
//
// The short posts go with it, because knowing who the two are is only half of it.

const { withApp, seed } = require('../lib');

const WED = '2026-08-12';

// LIMA is on days off on the Wednesday. MIKE is on leave. NOVEMBER and OSCAR work.
// E5 needs two and only gets one, so the sheet has something to say about where a spare body goes.
const day = seed({
  posts: [{ name: 'E5', min: 2 }, { name: 'JK-1', min: 1 }],
  deputies: [
    { name: 'NOVEMBER', group: 'M/T', post: 'E5', slot: 1 },
    { name: 'OSCAR', group: 'M/T', post: 'JK-1', slot: 2 },
    { name: 'MIKE', group: 'M/T', post: 'E5', slot: 3 },
    { name: 'LIMA', group: 'W/R', post: 'E5', slot: 4 },
  ],
  leave: [{ name: 'MIKE', type: 'SK8', start: WED, end: WED }],
});

exports.name = 'the roll call sheet accounts for the whole roster, and says what is still open';

exports.run = async (base, t) => {
  await withApp(base, { init: day }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(200);

    const sheet = await page.evaluate(() => ({
      read: Array.from(document.querySelectorAll('.rollcall .rc-list .rc-name'))
        .map((n) => n.textContent.trim()),
      foot: (document.querySelector('.rc-foot') || {}).textContent.replace(/\s+/g, ' ').trim(),
    }));

    t.soft(sheet.read.some((n) => /NOVEMBER/.test(n)), 'somebody working is read out',
      JSON.stringify(sheet.read));
    t.soft(!sheet.read.some((n) => /LIMA|MIKE/.test(n)),
      'and the two who are not in are not read out', JSON.stringify(sheet.read));

    t.soft(/Not in today \(1\)/.test(sheet.foot) && /MIKE \(SK8\)/.test(sheet.foot),
      'the one on leave is at the foot with the code, so the reason is on the paper', sheet.foot);
    t.soft(/On days off \(1\)/.test(sheet.foot) && /LIMA/.test(sheet.foot),
      'and so is the one whose rotation has them off -- this is the line that was missing',
      sheet.foot);
    t.soft(/Still open \(1\)/.test(sheet.foot) && /E5 short 1/.test(sheet.foot),
      'with what is uncovered, because that is the post list they do not have with them',
      sheet.foot);
    t.soft(/not on this company/i.test(sheet.foot),
      'and one line saying what a name missing from all of it means', sheet.foot);

    // Every deputy on the roster is accounted for somewhere on the sheet. This is the property
    // the whole thing rests on: if it ever stops being true, a missing name goes back to being
    // ambiguous and the sheet stops answering the question.
    const accounted = await page.evaluate(() => {
      const text = document.querySelector('.rollcall').textContent;
      return state.deputies.filter((d) => d.active && d.shiftId === current.shiftId)
        .filter((d) => text.indexOf(d.name) === -1).map((d) => d.name);
    });
    t.softEq(accounted.length, 0, 'nobody on the roster is left off the sheet entirely',
      JSON.stringify(accounted));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a full board says so rather than saying nothing ----------------------------------------
  // "Still open" going blank when everything is covered would read as a printing fault. It has to
  // state the good case out loud, because that is also an answer to "where do I put these two".
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'NOVEMBER', group: 'M/T', post: 'E5', slot: 1 }],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(200);
    const foot = await page.evaluate(() =>
      (document.querySelector('.rc-foot') || {}).textContent.replace(/\s+/g, ' ').trim());
    t.soft(/Still open \(0\)/.test(foot) && /every post is at its minimum/.test(foot),
      'a covered board is stated, not left blank', foot);
    t.soft(/On days off \(0\)\: nobody/.test(foot),
      'and so is a rotation with nobody off', foot);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
