'use strict';
// Leave takes somebody out of the day and opens a gap at the post they normally hold, with the
// reason on the card so nobody has to go and look it up.
//
// The one combination that is never guessed at is a move on top of leave. The leave book says
// they are off; the supervisor has placed them anyway. Either could be the truth, and picking
// one silently is how somebody gets marked present who is on holiday. It is reported and left
// on the screen.

const { withApp, seed, dayOf } = require('../lib');

exports.name = 'the leave book takes people out, and a move on top of leave is reported';

const WED = '2026-08-12', THU = '2026-08-13';

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Booking', min: 1 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'E5' },
        { name: 'BRAVO', group: 'M/T', post: 'Booking' },
      ],
      leave: [{ name: 'ALPHA', type: 'Vacation', start: '2026-08-11', end: '2026-08-13' }],
    }),
  }, async (page, pageErrors) => {
    const wed = await dayOf(page, WED);

    t.soft(wed.leave.length === 1 && wed.leave[0].name === 'ALPHA',
      'the deputy on leave is out of the working roster');
    t.soft(wed.leave[0].type === 'Vacation', 'and the type of leave is carried through');
    t.soft(!wed.working.some((w) => w.name === 'ALPHA'), 'they are not counted as working');

    const e5 = wed.byPost.find((b) => b.name === 'E5');
    t.soft(e5.gap === 1, 'their post shows a gap', 'gap was ' + e5.gap);
    t.soft(e5.away.some((a) => /ALPHA/.test(a) && /Vacation/.test(a)),
      'and the post says who is missing and why', e5.away.join('; '));

    // Inclusive counting, the way a leave book counts: 11th to the 13th is three days.
    const days = await page.evaluate(() => leaveDays(state.leave[0]));
    t.soft(days === 3, 'the 11th to the 13th is three days out', 'got ' + days);

    // The day after the last day out, they are back with nobody doing anything.
    const thu = await dayOf(page, THU);
    t.soft(!thu.working.some((w) => w.name === 'ALPHA'), 'still out on the last day of the leave');
    const fri = await dayOf(page, '2026-08-14');
    t.soft(fri.working.some((w) => w.name === 'ALPHA'),
      'back at work the day after the leave ends, without anybody putting them back');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a move on top of leave ----------------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Hospital Watch', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
      leave: [{ name: 'ALPHA', type: 'Sick', start: WED, end: WED }],
      days: { [WED]: { moves: { ALPHA: 'Hospital Watch' } } },
    }),
  }, async (page) => {
    const wed = await dayOf(page, WED);
    t.soft(wed.conflicts.length === 1, 'the clash is reported once', JSON.stringify(wed.conflicts));
    t.soft(/ALPHA/.test(wed.conflicts[0] || '') && /Sick/.test(wed.conflicts[0] || ''),
      'and it names the deputy and the leave', wed.conflicts[0]);
    t.soft(!wed.working.some((w) => w.name === 'ALPHA'),
      'until somebody settles it they are not silently counted as present');
    t.soft(wed.byPost.find((b) => b.name === 'Hospital Watch').filled === 0,
      'and the post they were placed at is not shown as covered on the strength of it');
  });

  // ---- marked off by hand beats everything ----------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
      days: { [WED]: { moves: { ALPHA: 'OFF' } } },
    }),
  }, async (page) => {
    const wed = await dayOf(page, WED);
    t.soft(!wed.working.some((w) => w.name === 'ALPHA'), 'marking somebody off takes them out');
    t.soft(wed.byPost.find((b) => b.name === 'E5').away.some((a) => /marked off/.test(a)),
      'and the post says they were marked off');
  });
};
