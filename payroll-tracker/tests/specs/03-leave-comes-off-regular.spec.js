'use strict';
// Adding hours to a day has to know the difference between hours you worked on top of your
// shift and hours you were not there for.
//
//   overtime  goes on top     -- 8 REG + 4 OT is a twelve hour Tuesday
//   vacation  comes off       -- 8 VAC on a work day is eight hours you were not there,
//                                not sixteen hours of pay
//
// Getting the second one backwards is a check estimate hundreds of dollars high, and it looks
// entirely plausible until payday. It has to be a spec.

const { withApp, seed, checkFor } = require('../lib');

exports.name = 'overtime goes on top of a shift; leave comes off it';

exports.run = async (base, t) => {
  await withApp(base, { init: seed({ daysOffGroup: 'S/S' }) }, async (page, pageErrors) => {
    // ---- overtime on a normal Monday ---------------------------------------------------
    let d = await page.evaluate(() => { addToDay('2026-08-03', 'OT1.5', 4); return dayEntries('2026-08-03'); });
    t.softEq(d.entries.length, 2, 'four hours of overtime leaves the regular eight where it was');
    t.softEq((d.entries.find((e) => e.code === 'REG') || {}).hours, 8, 'still eight hours regular');
    t.softEq((d.entries.find((e) => e.code === 'OT1.5') || {}).hours, 4, 'plus four hours overtime');

    let c = await checkFor(page, '2026-08-09');
    t.softEq(c.totalHours, 84, 'the fortnight is now eighty-four hours');
    // Overtime is 1.5 x the regular rate of $54.12, which is $81.18 -- not 1.5 x $53.78.
    t.softEq((c.lines.find((l) => l.code === 'OT1.5') || {}).perHour, 8118,
      'overtime is figured on the regular rate, not the base rate');
    t.softEq((c.lines.find((l) => l.code === 'OT1.5') || {}).cents, 32472, 'four hours of it is $324.72');

    // ---- vacation on a normal Tuesday --------------------------------------------------
    d = await page.evaluate(() => { addToDay('2026-08-04', 'VAC', 8); return dayEntries('2026-08-04'); });
    t.softEq(d.entries.length, 1, 'a whole day of vacation replaces the regular day');
    t.softEq(d.entries[0].code, 'VAC', 'and the day is vacation');
    c = await checkFor(page, '2026-08-09');
    t.softEq(c.totalHours, 84, 'a day of vacation does not add hours to the fortnight');
    t.softEq(c.hoursWorked, 76, 'and it comes off the hours actually worked');

    // ---- half a day ---------------------------------------------------------------------
    d = await page.evaluate(() => { addToDay('2026-08-05', 'SICK', 4); return dayEntries('2026-08-05'); });
    t.softEq((d.entries.find((e) => e.code === 'REG') || {}).hours, 4, 'four hours sick leaves four hours regular');
    t.softEq((d.entries.find((e) => e.code === 'SICK') || {}).hours, 4, 'and four hours sick');
    c = await checkFor(page, '2026-08-09');
    t.softEq(c.totalHours, 84, 'half a day off is still a full day paid');

    // ---- a day emptied on purpose --------------------------------------------------------
    const empty = await page.evaluate(() => {
      state.days['2026-08-06'] = { entries: [], note: '' };
      return { source: dayEntries('2026-08-06').source, n: dayEntries('2026-08-06').entries.length,
               total: buildPeriod('2026-08-09').totalHours };
    });
    t.softEq(empty.n, 0, 'a day emptied on purpose stays empty');
    t.softEq(empty.source, 'typed', 'it is a record of nothing, not an untouched day');
    t.softEq(empty.total, 76, 'and the eight hours do not creep back in');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
