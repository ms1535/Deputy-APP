'use strict';
// Overtime, and the two rules it has to keep.
//
// 1. The one-slot-per-day lock. A body already spoken for cannot be offered again to make a
//    second post look covered. That is the "who's already used up" rule.
// 2. No favoritism. The order is the people already off that day first, then the shift either
//    side; within each, fewest times asked, then longest since last asked. The counts behind
//    the order are on screen so a deputy who thinks they were skipped can be shown why not.
//
// A post that needs a certification only offers to people who hold it -- and somebody who does
// not hold it is shown as blocked with the reason, rather than dropped off the list, because
// "why wasn't I called" has to have an answer.

const { withApp, seed } = require('../lib');

exports.name = 'overtime is offered in a fixed order, and never to a body already used up';

const WED = '2026-08-12';   // T/W and W/R are off

const candidates = (page, date, postName) => page.evaluate(([d, pn]) => {
  const p = state.posts.find((x) => x.name === pn);
  return otCandidates(d, state.shifts[0].id, p.id).map((c) => ({
    name: c.dep.name, blocked: c.blocked, source: c.source, offers: c.hist.offers, last: c.hist.last,
  }));
}, [date, postName]);

exports.run = async (base, t) => {
  // ---- order among people on their days off --------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }],
      deputies: [
        { name: 'WORKING', group: 'M/T', post: 'E5' },     // in on Wednesday
        { name: 'ASKED_TWICE', group: 'T/W' },              // off Wednesday
        { name: 'ASKED_ONCE', group: 'T/W' },               // off Wednesday
        { name: 'NEVER_ASKED', group: 'W/R' },              // off Wednesday
      ],
      otLog: [
        { name: 'ASKED_TWICE', post: 'E5', date: '2026-07-01', result: 'declined' },
        { name: 'ASKED_TWICE', post: 'E5', date: '2026-07-02', result: 'declined' },
        { name: 'ASKED_ONCE', post: 'E5', date: '2026-07-03', result: 'declined' },
      ],
    }),
  }, async (page, pageErrors) => {
    const list = await candidates(page, WED, 'E5');
    const eligible = list.filter((c) => !c.blocked).map((c) => c.name);

    t.soft(eligible[0] === 'NEVER_ASKED', 'the person never asked is first',
      'order was ' + eligible.join(' > '));
    t.soft(eligible[1] === 'ASKED_ONCE', 'then the one asked once', 'order was ' + eligible.join(' > '));
    t.soft(eligible[2] === 'ASKED_TWICE', 'then the one asked twice', 'order was ' + eligible.join(' > '));
    t.soft(!eligible.includes('WORKING'),
      'somebody already working the shift is not on the overtime list');
    t.soft(list.every((c) => c.source === 'on days off' || c.blocked),
      'everyone offered is offered because they are off that day',
      JSON.stringify(list.map((c) => c.source)));

    // The counts behind the order are what the list is defended with.
    const twice = list.find((c) => c.name === 'ASKED_TWICE');
    t.soft(twice.offers === 2, 'the number of times asked is carried on the row', 'got ' + twice.offers);
    t.soft(twice.last === '2026-07-02', 'along with when they were last asked', 'got ' + twice.last);

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the lock: already used up today --------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }, { name: 'Booking', min: 2 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'E5' },
        { name: 'OFFTODAY', group: 'T/W' },
      ],
      // They came in on overtime for E5 already.
      otLog: [{ name: 'OFFTODAY', post: 'E5', date: WED, result: 'accepted' }],
    }),
  }, async (page) => {
    const list = await candidates(page, WED, 'Booking');
    const row = list.find((c) => c.name === 'OFFTODAY');
    t.soft(!!row, 'somebody already used up is still shown, not hidden');
    t.soft(!!row.blocked, 'but they cannot be offered a second post the same day');
    t.soft(/already on E5/.test(row.blocked || ''),
      'and the row says where they already are', row.blocked);

    // And the post they took is genuinely counted as filled by them.
    const filled = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const e5 = day.byPost.find((b) => b.post.name === 'E5');
      return { filled: e5.filled, names: e5.assigned.map((x) => x.dep.name) };
    }, WED);
    t.soft(filled.names.includes('OFFTODAY'), 'the overtime body counts towards its post',
      filled.names.join(','));
  });

  // ---- certifications -------------------------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Hospital Watch', min: 1, certs: ['Hospital Watch'] }],
      deputies: [
        { name: 'CERTIFIED', group: 'T/W', certs: ['Hospital Watch'] },
        { name: 'NOT_CERTIFIED', group: 'T/W' },
      ],
    }),
  }, async (page) => {
    const list = await candidates(page, WED, 'Hospital Watch');
    const yes = list.find((c) => c.name === 'CERTIFIED');
    const no = list.find((c) => c.name === 'NOT_CERTIFIED');
    t.soft(yes && !yes.blocked, 'the certified deputy can be asked');
    t.soft(no && !!no.blocked, 'the uncertified one cannot');
    t.soft(/not certified/.test((no || {}).blocked || ''),
      'and is shown the reason rather than dropped off the list', (no || {}).blocked);
  });

  // ---- ranks do not share a rotation ------------------------------------------------------
  // A post is a deputy post. A sergeant sitting above a deputy on its call list is the exact
  // "why him and not me" the ordering exists to answer, so supervisors are not on it at all.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [
        { name: 'DEPUTY', group: 'T/W' },
        { name: 'SGT. STRAND', group: 'T/W', supervisor: true },
      ],
    }),
  }, async (page) => {
    const list = await candidates(page, WED, 'E5');
    t.soft(list.some((c) => c.name === 'DEPUTY'), 'the deputy is on the call list');
    t.soft(!list.some((c) => c.name === 'SGT. STRAND'),
      'the supervisor is not, at any position', list.map((c) => c.name).join(','));
  });

  // ---- somebody on leave is never offered ------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ONLEAVE', group: 'T/W' }],
      leave: [{ name: 'ONLEAVE', type: 'FMLA', start: WED, end: WED }],
    }),
  }, async (page) => {
    const list = await candidates(page, WED, 'E5');
    const row = list.find((c) => c.name === 'ONLEAVE');
    t.soft(row && /FMLA/.test(row.blocked || ''),
      'a deputy on leave is blocked with the leave named', row && row.blocked);
  });

  // ---- logging an offer moves them down the order next time -----------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }],
      deputies: [{ name: 'ALPHA', group: 'T/W' }, { name: 'BRAVO', group: 'T/W' }],
    }),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; }, WED);
    const before = (await candidates(page, WED, 'E5')).filter((c) => !c.blocked).map((c) => c.name);
    t.soft(before[0] === 'ALPHA', 'alphabetical while nobody has been asked', before.join(' > '));

    await page.evaluate(() => {
      const p = state.posts.find((x) => x.name === 'E5');
      logOT(state.deputies.find((x) => x.name === 'ALPHA').id, p.id, 'declined');
    });
    const after = (await candidates(page, WED, 'E5')).filter((c) => !c.blocked).map((c) => c.name);
    t.soft(after[0] === 'BRAVO', 'once asked, they go behind the person who has not been',
      after.join(' > '));
  });
};
