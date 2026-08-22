'use strict';
// Overtime, and the rules it has to keep.
//
// **The policy changed, twice.** This is the part of the app people file grievances about, so
// each change is written down rather than quietly re-sorted.
//
// 1. Overtime is never offered on a deputy's own days off. The only candidates are the companies
//    either side, who can hold over or come in early, plus anybody carried in the overtime pool.
// 2. **The app no longer puts anybody ahead of anybody else.** It used to rank the list by fewest
//    times asked, then longest since last asked. The union does not allow overtime to be handed
//    out on a record of who has worked more or been asked more, so ranking by those counts was
//    the app picking favourites on the office's behalf. What is left is everybody who can be
//    asked, by name.
//
// What has not changed:
//   * The one-slot-per-day lock. A body already spoken for cannot be offered again.
//   * Somebody who cannot be asked stays on the list *with the reason showing*, rather than
//     being dropped off it -- "why wasn't I called" has to have an answer.
//   * The counts are still kept and still shown. They are a record of who was asked and what
//     they said, and they decide nothing.

const { withApp, seed } = require('../lib');

exports.name = 'overtime ranks nobody, and is never offered to a body already used up';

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
  // ---- the app puts nobody ahead of anybody ------------------------------------------------
  // Everyone below works a group that is ON duty on the Wednesday, so nobody is excluded for
  // being on their days off. A-Co is short; B-Co and C-Co are the shifts either side.
  //
  // ASKED_TWICE has been asked twice and NEVER_ASKED not at all. Under the old rule that decided
  // the order. It must not now.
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

    t.softEq(eligible.join(','), 'ASKED_ONCE,ASKED_TWICE,NEVER_ASKED',
      'everybody who can be asked is listed by name, with nobody moved up for having been asked less',
      eligible.join(' > '));
    t.soft(eligible.indexOf('NEVER_ASKED') > eligible.indexOf('ASKED_TWICE'),
      'the person never asked is not promoted above the person asked twice -- that is the union rule',
      eligible.join(' > '));
    t.soft(!eligible.includes('OWN_SHIFT'),
      'somebody already working the short shift is not on its overtime list',
      eligible.join(','));

    // Kept and shown, because "asked and took it" and "asked and turned it down" is a record the
    // office needs. It just does not decide anything.
    const twice = list.find((c) => c.name === 'ASKED_TWICE');
    t.soft(!!twice && twice.offers === 2, 'the number of times asked is still carried on the row',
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

  // ---- being asked does not move anybody -----------------------------------------------------
  // This used to assert the opposite: asking somebody pushed them down the list. That was the
  // ranking the union objects to, so the same scenario now pins that nothing moves.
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
    t.soft(before[0] === 'ALPHA', 'listed by name', before.join(' > '));

    await page.evaluate(() => {
      const p = state.posts.find((x) => x.name === 'E5');
      logOT(state.deputies.find((x) => x.name === 'ALPHA').id, p.id, 'declined');
    });
    const after = (await candidates(page, WED, 'E5')).filter((c) => !c.blocked).map((c) => c.name);
    t.softEq(after.join(','), 'ALPHA,BRAVO',
      'asking somebody does not push them down the list -- the order is the same as before',
      before.join(' > ') + '  ->  ' + after.join(' > '));

    // The asking is still on the record, which is the whole reason it is logged.
    const alpha = (await candidates(page, WED, 'E5')).find((c) => c.name === 'ALPHA');
    t.soft(alpha && alpha.offers === 1, 'but it is recorded against them', JSON.stringify(alpha));
  });
  // ---- the project code is optional, and printing it is a printing decision ---------------------
  // Two things a supervisor ran into. The overtime dialog refused to save without a project code,
  // which is an accounting detail often not known at the moment somebody says yes on the phone --
  // so a thirty-second job became a hunt through a list before the overtime could be recorded at
  // all. And the "print this code on schedules" checkbox lived in the same dialog: the answer was
  // given days early, by whoever logged the overtime, and could not be changed afterwards without
  // deleting the assignment and entering it again.
  //
  // So the code is optional, and whether codes reach the sheet is asked when printing. The answer
  // is remembered, because whoever wants the codes wants them every time.
  await withApp(base, {
    init: seed({
      shifts: SHIFTS,
      posts: [{ name: 'JK-B2', min: 1 }],
      deputies: [
        // ALPHA is off on the Wednesday, so the post is actually short and BRAVO can be offered.
        { name: 'ALPHA', group: 'W/R', post: 'JK-B2', shift: 0 },
        { name: 'BRAVO', group: 'M/T', shift: 1, certified: true },
      ],
    }),
  }, async (page, pageErrors) => {
    const saved = await page.evaluate(async (d) => {
      current.date = d;
      current.shiftId = state.shifts[0].id;
      const dep = state.deputies.find((x) => x.name === 'BRAVO');
      const p = state.posts.find((x) => x.name === 'JK-B2');

      // Answer the overtime dialog with the hours it offers and no project code at all.
      const answer = setInterval(() => {
        const ov = document.getElementById('modalOverlay');
        if (!ov || !ov.classList.contains('open')) return;
        const code = document.getElementById('otProjectCode');
        if (code) code.value = '';
        const bs = document.getElementById('modalActions').querySelectorAll('button');
        if (bs.length) bs[bs.length - 1].click();
      }, 40);
      await logOT(dep.id, p.id, 'accepted');
      clearInterval(answer);

      const entry = state.otLog[state.otLog.length - 1];
      return { logged: state.otLog.length, code: entry && entry.projectCode,
               hours: entry && entry.hours };
    }, WED);

    t.softEq(saved.logged, 1, 'the overtime is recorded with no project code');
    t.softEq(saved.code, '', 'and the code is simply empty rather than refused');
    t.soft(!!saved.hours, 'while the hours, which the coverage arithmetic needs, are still there',
      String(saved.hours));

    // ---- the sheet asks, and remembers ---------------------------------------------------------
    const printing = await page.evaluate(async () => {
      const entry = state.otLog[state.otLog.length - 1];
      entry.projectCode = 'PR-1234';

      const open = async () => {
        choosePrint();
        await new Promise((r) => setTimeout(r, 60));
        const box = document.getElementById('printOtCodes');
        const asked = !!box;
        const checkedByDefault = asked && box.checked;
        if (asked) box.checked = true;
        // Take the first print choice, which carries the checkbox answer with it.
        document.querySelectorAll('#modalActions .print-option')[0].click();
        await new Promise((r) => setTimeout(r, 40));
        return { asked, checkedByDefault };
      };

      const first = await open();
      const remembered = otCodesOnPrint;
      const hidden = document.body.classList.contains('no-ot-codes');
      const second = await open();
      return { first, remembered, hidden, secondDefault: second.checkedByDefault };
    });

    t.soft(printing.first.asked,
      'printing asks about the code, because that is when the question matters');
    t.soft(!printing.first.checkedByDefault,
      'and does not tick it on somebody\'s behalf the first time');
    t.soft(printing.remembered, 'the answer is kept');
    t.soft(!printing.hidden, 'so the codes are on the sheet once it is yes');
    t.soft(printing.secondDefault,
      'and the next print comes up already answered, rather than asking every day');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
