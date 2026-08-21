'use strict';
// Each shift keeps its own. The leave book is linked per shift, the import record is kept per
// shift, and a name is matched against that shift's roster and no other.
//
// The reason is not tidiness. Three companies share a jail and share surnames, and a leave book
// for A Company that quietly matched somebody on C Company would take a deputy off a board they
// were never on. It also makes the app learnable: a supervisor can be shown their own shift
// without any of it depending on what the other two have done.
//
// The names here are invented.

const { withApp, seed } = require('../lib');

const threeCompanies = seed({
  shifts: ['A Company', 'B Company', 'C Company'],
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'ZALIPKSI', group: 'M/T', post: 'E5', shift: 0 },
    { name: 'BRAVO', group: 'M/T', shift: 1 },
    // The same surname on another company. This is the one that used to cross over.
    { name: 'ZALIPKSI', group: 'T/W', shift: 2, id: 'c' },
  ],
});

exports.name = 'each shift keeps its own leave book, and a name is matched against that shift only';

exports.run = async (base, t) => {
  await withApp(base, { init: threeCompanies }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const [a, b, c] = state.shifts.map((s) => s.id);

      // A Company imports its book. Nothing about it belongs to B or C.
      current.shiftId = a;
      importJakLeaveRows(
        [{ name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' }],
        'A book.xlsx', a);

      const seen = {};
      [['a', a], ['b', b], ['c', c]].forEach(([label, id]) => {
        current.shiftId = id;
        const row = setupChecks().find((x) => /not matched/i.test(x.title));
        seen[label] = !!row;
      });

      current.shiftId = a;
      return {
        seen,
        records: Object.keys(lastLeaveImports),
        /* The surname the roster actually holds, asked of each company in turn. ZALIPSKI above
           is the misspelling the book carries, which is why it comes back unmatched -- a
           different question from whether a correct name crosses shifts. */
        onA: (resolveName('ZALIPKSI', a).deputy || {}).shiftId === a,
        onC: (resolveName('ZALIPKSI', c).deputy || {}).shiftId === c,
        notOnB: !resolveName('ZALIPKSI', b).deputy,
      };
    });

    t.soft(out.seen.a, 'the shift that imported sees its own unmatched name');
    t.soft(!out.seen.b, 'the shift that did not import is not told about it');
    t.soft(!out.seen.c, 'nor is the third');
    t.softEq(out.records.length, 1, 'one import record, belonging to one shift',
      JSON.stringify(out.records));

    t.soft(out.onA, 'a name resolves to the deputy on the shift it was asked about');
    t.soft(out.onC, 'and to the other one when asked about that shift');
    t.soft(out.notOnB, 'and to nobody on a shift that has no such surname');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a shell left by a previous import is merged into the established record ------------------
  // A seniority import can create a clean full-name record beside an established misspelled one.
  // The established record is the one that must survive: leave, days off and the OT log all hang
  // off its id, and the clean one is empty by definition.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [
        // Established: misspelled surname, but it has a group, a post and leave against it.
        { name: 'MATNY', group: 'M/T', post: 'E5', slot: 4 },
        // The shell a previous import left behind: right spelling, right badge, nothing else.
        { name: 'MATNEY, JAZMINE', slot: 40, id: 'shell' },
      ],
      leave: [{ name: 'MATNY', type: 'VA8', start: '2026-08-12', end: '2026-08-12' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      state.deputies.find((d) => d.name === 'MATNEY, JAZMINE').badge = '1790';
      const rows = [['SENIORITY LIST'],
        [1, 'MATNEY', 'JAZMINE', 1790, 'DEPUTY 1 NON POTC'],
        [2, 'ALPHA', 'ANNE', 1000, 'DEPUTY 1'],
        [3, 'BRAVO', 'BEN', 1001, 'DEPUTY 1']];
      const plan = seniorityPlan(parseSeniority(rows));
      const res = applySeniority(plan, false);
      const keptLeave = state.leave.length;
      const orphaned = state.leave.filter((l) => !deputy(l.deputyId)).length;
      return { res, keptLeave, orphaned, names: state.deputies.map((d) => d.name) };
    });

    t.softEq(out.res.merged, 1, 'the empty duplicate is removed', JSON.stringify(out.names));
    t.soft(!out.names.includes('MATNEY, JAZMINE'),
      'and it is the shell that goes, not the record with the history',
      JSON.stringify(out.names));
    t.softEq(out.keptLeave, 1, 'the leave is still there');
    t.softEq(out.orphaned, 0, 'and still attached to somebody who exists');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- but not when the badge does not agree ----------------------------------------------------
  // Without the badge check this would merge two different people whose surnames happen to be one
  // letter apart, and the loser's record would be deleted.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [
        { name: 'MATNY', group: 'M/T', post: 'E5', slot: 4 },
        { name: 'MATNEY, JAZMINE', slot: 40, id: 'shell' },
      ],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      state.deputies.find((d) => d.name === 'MATNEY, JAZMINE').badge = '9999';
      const rows = [['SENIORITY LIST'],
        [1, 'MATNEY', 'JAZMINE', 1790, 'DEPUTY 1'],
        [2, 'ALPHA', 'ANNE', 1000, 'DEPUTY 1'],
        [3, 'BRAVO', 'BEN', 1001, 'DEPUTY 1']];
      const res = applySeniority(seniorityPlan(parseSeniority(rows)), false);
      return { merged: res.merged, names: state.deputies.map((d) => d.name) };
    });
    t.softEq(out.merged, 0, 'a badge that does not match is not merged on a hunch');
    t.soft(out.names.includes('MATNY') && out.names.includes('MATNEY, JAZMINE'),
      'both are left standing for a person to sort out', JSON.stringify(out.names));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
