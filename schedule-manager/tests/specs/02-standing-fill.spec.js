'use strict';
// The point of the whole app: on a normal day the supervisor enters nothing. Everybody who is
// working is already standing in their own post, and the posts read as covered.
//
// If this ever stops being true the app has become a data-entry job, which is the thing it
// exists to replace.

const { withApp, seed, dayOf } = require('../lib');

exports.name = 'a normal day fills itself in with no data entry';

const WED = '2026-08-12';   // a Wednesday: T/W and W/R are off

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'E4', min: 1 }, { name: 'Booking', min: 2 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'E5' },
        { name: 'BRAVO', group: 'M/T', post: 'E4' },
        { name: 'CHARLIE', group: 'F/S', post: 'Booking' },
        { name: 'DELTA', group: 'S/S', post: 'Booking' },
      ],
    }),
  }, async (page, pageErrors) => {
    const day = await dayOf(page, WED);

    t.soft(day.working.length === 4, 'everybody is working on a Wednesday', 'got ' + day.working.length);
    t.soft(day.working.every((w) => w.post), 'everybody has a post without anyone placing them');
    t.soft(day.working.every((w) => !w.moved), 'nobody is flagged as moved on a normal day');
    t.soft(day.unassigned.length === 0, 'nobody is left without a post', day.unassigned.join(','));

    const e5 = day.byPost.find((b) => b.name === 'E5');
    const booking = day.byPost.find((b) => b.name === 'Booking');
    t.soft(e5.filled === 1 && e5.gap === 0, 'E5 is covered by its standing deputy');
    t.soft(booking.filled === 2 && booking.gap === 0, 'Booking has both its standing deputies');
    t.soft(day.gaps.length === 0, 'no gaps on a full day', day.gaps.join(','));

    // Nothing has been written for this day: a day record only exists once somebody changes
    // something. Otherwise every day the supervisor merely looked at gets saved.
    const stored = await page.evaluate(() => Object.keys(state.days).length);
    t.soft(stored === 0, 'looking at a day does not record anything against it', 'got ' + stored);

    // A post whose standing people are all off shows the gap and says why, without anybody
    // having to work it out.
    const mon = await dayOf(page, '2026-08-10');
    const e5mon = mon.byPost.find((b) => b.name === 'E5');
    t.soft(e5mon.gap === 1, 'on Monday E5 is short because its M/T deputy is off');
    t.soft(e5mon.away.some((a) => /ALPHA/.test(a) && /days off/.test(a)),
      'the post says who is normally there and why they are not', e5mon.away.join('; '));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
