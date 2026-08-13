'use strict';
// Overtime, and the rules it has to keep.
//
// **The policy changed.** Overtime is now never offered on a deputy's own days off: the only
// candidates are the companies either side, who can hold over or come in early, plus anybody
// carried in the overtime pool. An earlier build offered days-off deputies first, and this
// spec used to pin that. If the contract changes back, this spec changes with it -- but it is
// pinned either way, because "who gets called" is the thing people file grievances about.
//
// What has not changed:
//   * The one-slot-per-day lock. A body already spoken for cannot be offered again.
//   * No favoritism. Fewest times asked, then longest since last asked, then alphabetical.
//     The counts behind the order stay on the row, so the list defends itself.
//   * Somebody who cannot be asked stays on the list *with the reason showing*, rather than
//     being dropped off it -- "why wasn't I called" has to have an answer.

const { withApp, seed } = require('../lib');

exports.name = 'overtime is offered in a fixed order, and never to a body already used up';

const WED = '2026-08-12';
const SHIFTS = ['A-Co', 'B-Co', 'C-Co'];

const candidates = (page, date, postName, shiftIndex) => page.evaluate(([d, pn, si]) => {
  const p = state.posts.find((x) => x.name === pn);
  return otCandidates(d, state.shifts[si || 0].id, p.id).map((c) => ({
    name: c.dep.name, blocked: c.blocked, source: c.source,
    offers: c.hist.offers, last: c.hist.last,
  }));
}, [date, postName, shiftIndex]);

exports.run = async (base, t) => {
  // ---- the order among the shifts either side ---------------------------------------------
  // Everyone below works a group that is ON duty on the Wednesday, so nobody is excluded for
  // being on their days off. A-Co is short; B-Co and C-Co are the shifts either side.
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'E5', min: 2 }],
      deputies: [
        { name: 'OWN_SHIFT', shift: 0, group: 'M/T', post: 'E5' },
        { name: 'ASKED_TWICE', shift: 1, group: 'M/T' },
        { name: 'ASKED_ONCE', shift: 1, group: 'M/T' },
        { name: 'NEVER_ASKED', shift: 2, group: 'M/T' },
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
    t.soft(!eligible.includes('OWN_SHIFT'),
      'somebody already working the short shift is not on its overtime list',
      eligible.join(','));

    const twice = list.find((c) => c.name === 'ASKED_TWICE');
    t.soft(!!twice && twice.offers === 2, 'the number of times asked is carried on the row',
      JSON.stringify(twice));
    t.soft(!!twice && twice.last === '2026-07-02', 'along with when they were last asked',
      JSON.stringify(twice));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- days off are not overtime ------------------------------------------------------------
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'E5', min: 2 }],
      deputies: [
        // T/W is off on the Wednesday; M/T is working it. Both sit on the shift next door.
        { name: 'ON_DAYS_OFF', shift: 1, group: 'T/W' },
        { name: 'WORKING_NEXT_DOOR', shift: 1, group: 'M/T' },
      ],
    }),
  }, async (page) => {
    const names = (await candidates(page, WED, 'E5')).map((c) => c.name);
    t.soft(!names.includes('ON_DAYS_OFF'),
      'a deputy on their regular days off is never offered overtime', names.join(','));
    t.soft(names.includes('WORKING_NEXT_DOOR'),
      'while the shift either side is', names.join(','));
  });

  // ---- the lock: already used up today ------------------------------------------------------
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'E5', min: 2 }, { name: 'Kitchen', min: 2 }],
      deputies: [
        { name: 'ALPHA', shift: 0, group: 'M/T', post: 'E5' },
        { name: 'NEXT_DOOR', shift: 1, group: 'M/T' },
      ],
      otLog: [{ name: 'NEXT_DOOR', post: 'E5', date: WED, result: 'accepted', shift: 0 }],
    }),
  }, async (page) => {
    const row = (await candidates(page, WED, 'Kitchen')).find((c) => c.name === 'NEXT_DOOR');
    t.soft(!!row, 'somebody already used up is still shown, not hidden');
    t.soft(!!row && !!row.blocked, 'but cannot be offered a second post the same day');
    t.soft(!!row && /already accepted/i.test(row.blocked || ''),
      'and the row says why', row && row.blocked);
  });

  // ---- what a post requires ------------------------------------------------------------------
  // Certification is now a single flag covering everything that leaves the facility, and
  // Master Control has its own training. Both block *with the reason shown*.
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'Hospital Watch', min: 1 }, { name: 'Master Control', min: 1 }],
      deputies: [
        { name: 'CERTIFIED', shift: 1, group: 'M/T', certified: true },
        { name: 'NOT_CERTIFIED', shift: 1, group: 'M/T' },
        { name: 'MC_TRAINED', shift: 1, group: 'M/T', masterControlTrained: true },
      ],
    }),
  }, async (page) => {
    const hw = await candidates(page, WED, 'Hospital Watch');
    const yes = hw.find((c) => c.name === 'CERTIFIED');
    const no = hw.find((c) => c.name === 'NOT_CERTIFIED');
    t.soft(!!yes && !yes.blocked, 'a certified deputy can be asked for an off-site post');
    t.soft(!!no && !!no.blocked, 'an uncertified one cannot');
    t.soft(!!no && /certified/i.test(no.blocked || ''),
      'and is shown the reason rather than dropped off the list', no && no.blocked);

    const mc = await candidates(page, WED, 'Master Control');
    const trained = mc.find((c) => c.name === 'MC_TRAINED');
    const untrained = mc.find((c) => c.name === 'NOT_CERTIFIED');
    t.soft(!!trained && !trained.blocked, 'Master Control goes to somebody trained on it');
    // The office calls it the Control Center, so that is what the reason says. The reason is
    // what gets read back to somebody asking why they were not called, so it has to be in the
    // words they use.
    t.soft(!!untrained && /control cent(er|re)/i.test(untrained.blocked || ''),
      'and says so for anybody who is not', untrained && untrained.blocked);
  });

  // ---- on leave is never offered ---------------------------------------------------------
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ONLEAVE', shift: 1, group: 'M/T' }],
      leave: [{ name: 'ONLEAVE', type: 'FMLA', start: WED, end: WED }],
    }),
  }, async (page) => {
    const row = (await candidates(page, WED, 'E5')).find((c) => c.name === 'ONLEAVE');
    t.soft(!!row && /FMLA/.test(row.blocked || ''),
      'a deputy on leave is blocked with the leave named', row && row.blocked);
  });

  // ---- being asked moves you down next time ------------------------------------------------
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'E5', min: 2 }],
      deputies: [
        { name: 'ALPHA', shift: 1, group: 'M/T' },
        { name: 'BRAVO', shift: 1, group: 'M/T' },
      ],
    }),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; current.shiftId = state.shifts[0].id; }, WED);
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
