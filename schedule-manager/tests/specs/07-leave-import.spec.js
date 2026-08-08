'use strict';
// Reading the leave book off a spreadsheet.
//
// The parts that matter: dates arrive in whatever form the sheet keeps them (a real date, a
// typed 8/12/26, or Excel's day count), durations are worked out rather than trusted, the same
// import run twice does not double the book, and a name that cannot be matched to exactly one
// deputy is reported rather than guessed at. The wrong person marked off is worse than a name
// the supervisor has to place by hand.

const { withApp, seed } = require('../lib');

exports.name = 'the leave book imports, counts its own days, and never guesses a name';

const roster = {
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'BAINBRIDGE', group: 'M/T', post: 'E5' },
    { name: 'J MERIDIAN', group: 'T/W', post: 'E5' },
    { name: 'S MERIDIAN', group: 'W/R', post: 'E5' },
  ],
};

const importRows = (page, rows, map) => page.evaluate(([r, m]) =>
  importLeaveRows(r, m, 'test.csv'), [rows, map]);

exports.run = async (base, t) => {
  await withApp(base, { init: seed(roster) }, async (page, pageErrors) => {
    const map = { name: 0, type: 1, from: 2, to: 3 };

    // ---- the ordinary case --------------------------------------------------------------
    let res = await importRows(page, [
      ['BAINBRIDGE', 'Vacation', '2026-08-12', '2026-08-14'],
    ], map);
    t.soft(res.added === 1, 'a straightforward row is read', JSON.stringify(res));

    let stored = await page.evaluate(() => state.leave.map((l) => ({
      who: deputyName(l.deputyId), type: l.type, start: l.start, end: l.end, days: leaveDays(l),
    })));
    t.soft(stored[0].who === 'BAINBRIDGE' && stored[0].type === 'Vacation', 'against the right deputy');
    t.soft(stored[0].days === 3, 'the 12th to the 14th is three days out', 'got ' + stored[0].days);

    // ---- the same import run twice ------------------------------------------------------
    res = await importRows(page, [['BAINBRIDGE', 'Vacation', '2026-08-12', '2026-08-14']], map);
    t.soft(res.added === 0 && res.duplicates === 1,
      'running the same import again does not double the book', JSON.stringify(res));

    // ---- the date forms a leave book actually contains ----------------------------------
    res = await importRows(page, [
      ['BAINBRIDGE', 'Sick', '8/3/26', '8/3/26'],        // typed by hand
      ['BAINBRIDGE', 'Comp', '46000', '46000'],           // Excel's own day count
    ], map);
    t.soft(res.added === 2, 'a typed date and an Excel serial both read', JSON.stringify(res));
    stored = await page.evaluate(() => state.leave.map((l) => l.start).sort());
    t.soft(stored.includes('2026-08-03'), 'the typed 8/3/26 becomes the 3rd of August',
      stored.join(','));
    // The epoch is 30 Dec 1899, not the 31st, because Excel pretends 1900 was a leap year.
    // The anchor that proves it: serial 25569 is the day the Unix epoch starts.
    const epoch = await page.evaluate(() => excelDate(25569));
    t.soft(epoch === '1970-01-01', 'the Excel day count is anchored on the right epoch', epoch);
    const serial = await page.evaluate(() => excelDate(46000));
    t.soft(serial === '2025-12-09', 'and a modern serial converts to the right day', serial);

    // ---- a row with no usable date ------------------------------------------------------
    res = await importRows(page, [['BAINBRIDGE', 'Vacation', 'sometime', '']], map);
    t.soft(res.added === 0 && res.badDates === 1,
      'a row whose date cannot be read is counted and skipped, not stored blank',
      JSON.stringify(res));

    // ---- one day, when the sheet has no end column --------------------------------------
    res = await importRows(page, [['BAINBRIDGE', 'Personal', '2026-09-01', '']],
      { name: 0, type: 1, from: 2, to: -1 });
    t.soft(res.added === 1, 'a sheet with no "last day" column still reads');
    const oneDay = await page.evaluate(() =>
      state.leave.filter((l) => l.type === 'Personal').map((l) => l.start + '..' + l.end)[0]);
    t.soft(oneDay === '2026-09-01..2026-09-01', 'and each row is one day out', oneDay);

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- matching names ---------------------------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    const map = { name: 0, type: 1, from: 2, to: 3 };

    // A leave book and a realignment sheet are typed by different people.
    let res = await importRows(page, [
      ['Bainbridge', 'Vacation', '2026-08-12', '2026-08-12'],
      ['BAINBRIDGE, MICHAEL', 'Sick', '2026-08-13', '2026-08-13'],
    ], map);
    t.soft(res.added === 2, 'a different case and a "Last, First" both find the deputy',
      JSON.stringify(res));
    const who = await page.evaluate(() =>
      Array.from(new Set(state.leave.map((l) => deputyName(l.deputyId)))));
    t.soft(who.length === 1 && who[0] === 'BAINBRIDGE', 'and both land on the same person', who.join(','));

    // Two deputies share a surname. Without a first name or initial there is no way to tell
    // them apart, and the app must not pick one.
    res = await importRows(page, [['MERIDIAN', 'Vacation', '2026-08-20', '2026-08-20']], map);
    t.soft(res.added === 0, 'an ambiguous surname is not assigned to anybody', JSON.stringify(res));
    t.soft(res.unmatched.includes('MERIDIAN'), 'it is reported back for the supervisor to place',
      JSON.stringify(res.unmatched));

    // With the initial it is no longer ambiguous.
    res = await importRows(page, [['J MERIDIAN', 'Vacation', '2026-08-21', '2026-08-21']], map);
    t.soft(res.added === 1, 'the initial tells them apart', JSON.stringify(res));
    const meridian = await page.evaluate(() =>
      state.leave.filter((l) => l.start === '2026-08-21').map((l) => deputyName(l.deputyId))[0]);
    t.soft(meridian === 'J MERIDIAN', 'and it is the right one of the two', meridian);

    // Somebody not on the roster at all.
    res = await importRows(page, [['NOBODY', 'Vacation', '2026-08-22', '2026-08-22']], map);
    t.soft(res.added === 0 && res.unmatched.includes('NOBODY'),
      'a name that is not on the roster is reported, not invented', JSON.stringify(res));
  });

  // ---- a CSV, end to end -----------------------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    const rows = await page.evaluate(() =>
      readCsv('Name,Type,Start,End\nBAINBRIDGE,Vacation,2026-08-12,2026-08-14\n"MERIDIAN, J",Sick,2026-08-15,2026-08-15\n')[0].rows);
    t.soft(rows.length === 3, 'the CSV reads its heading row and both rows', 'got ' + rows.length);
    t.soft(rows[2][0] === 'MERIDIAN, J', 'a quoted field containing a comma stays one field',
      JSON.stringify(rows[2]));

    const res = await page.evaluate((r) =>
      importLeaveRows(r.slice(1), { name: 0, type: 1, from: 2, to: 3 }, 'book.csv'), rows);
    t.soft(res.added === 2, 'and both rows import', JSON.stringify(res));

    // The imported leave actually takes the deputy off the day. On this Wednesday the other two
    // E5 deputies are on their days off (T/W and W/R), so nobody is left holding the post.
    const out = await page.evaluate(() => {
      const day = buildDay('2026-08-12', state.shifts[0].id);
      return {
        leave: day.onLeave.map((x) => x.dep.name),
        gap: day.byPost[0].gap,
        away: day.byPost[0].away,
      };
    });
    t.soft(out.leave.includes('BAINBRIDGE'), 'the imported leave takes them off the day', out.leave.join(','));
    t.soft(out.gap === 1, 'and their post shows the gap', 'gap ' + out.gap);
    t.soft(out.away.some((a) => /BAINBRIDGE/.test(a) && /Vacation/.test(a)),
      'naming the imported leave as the reason', out.away.join('; '));
  });
};
