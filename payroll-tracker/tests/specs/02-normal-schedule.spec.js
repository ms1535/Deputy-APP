'use strict';
// A regular fortnight is ten eights and nobody should have to type it. The days-off group
// fills the sheet in and only the days that were not normal get touched.
//
// The part that matters is what "untouched" means. A day nobody has been near holds no record
// at all, so changing the days-off group has to correct every one of them at once. If the app
// ever writes eight hours onto a day just to show eight hours, a realignment quietly leaves a
// fortnight of wrong days behind it.

const { withApp, seed, checkFor } = require('../lib');

exports.name = 'the days-off group fills the sheet in; only the odd days get typed';

exports.run = async (base, t) => {
  // S/S is off Saturday and Sunday, so the fortnight is ten eight-hour days.
  await withApp(base, { init: seed({ daysOffGroup: 'S/S' }) }, async (page, pageErrors) => {
    const c = await checkFor(page, '2026-08-09');
    t.softEq(c.totalHours, 80, 'a normal fortnight is eighty hours with nothing typed in');
    t.softEq(c.gross, 430240, 'and that is $4,302.40 at $53.78');

    const sat = await page.evaluate(() => dayEntries('2026-08-08'));
    t.softEq(sat.source, 'off', 'a Saturday on the S/S group is a day off');
    t.softEq(sat.entries.length, 0, 'and has nothing on it');

    const mon = await page.evaluate(() => dayEntries('2026-08-03'));
    t.softEq(mon.source, 'schedule', 'a Monday is filled in by the schedule, not by a record');
    t.softEq(mon.entries[0].hours, 8, 'at eight hours');

    // Nothing has been typed, so nothing is stored. This is what lets a group change fix
    // every untouched day at once.
    const stored = await page.evaluate(() => Object.keys(state.days).length);
    t.softEq(stored, 0, 'an untouched fortnight stores no days at all');

    const after = await page.evaluate(() => {
      state.pay.daysOffGroup = 'M/T';
      const p = buildPeriod('2026-08-09');
      return { total: p.totalHours, sat: dayEntries('2026-08-08').source, mon: dayEntries('2026-08-03').source };
    });
    t.softEq(after.total, 80, 'moving to another group is still eighty hours');
    t.softEq(after.sat, 'schedule', 'but Saturday is now a work day');
    t.softEq(after.mon, 'off', 'and Monday is now off -- with nothing re-typed');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // With no group set nothing is assumed. An app that guessed here would put hours on days
  // somebody never worked, and the estimate would be high for a reason nobody could see.
  await withApp(base, { init: seed({ daysOffGroup: '' }) }, async (page) => {
    const c = await checkFor(page, '2026-08-09');
    t.softEq(c.totalHours, 0, 'with no days-off group set, nothing is assumed');
  });
};
