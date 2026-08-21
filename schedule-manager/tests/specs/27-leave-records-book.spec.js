'use strict';
// The leave book that replaces the wall calendar.
//
// The old one is a month per sheet drawn as a calendar -- week bands across the page, a day
// number over each column, names typed underneath. Reading it means inferring which month a band
// belongs to when a week straddles the end of one, and that inference is the most fragile thing
// in the import.
//
// The new one keeps a table of records: a name, a category, a code, and the dates it runs from
// and to. One row for the 3rd to the 7th instead of five cells scattered across a grid. Nothing
// to infer, and a column can move without the reader silently reading the wrong one.
//
// Both are read for as long as the changeover takes. The names here are invented; the real book
// is not in this repo.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
});

// The shape of the real sheet: a title, a note, then the heading row.
const book = (rows) => ({
  name: 'LEAVE RECORDS',
  rows: [
    ['IMPORTED LEAVE HISTORY'],
    [],
    ['5142 daily entries were read from the 2026 book'],
    [],
    ['RECORD ID', 'EMPLOYEE NAME', 'CATEGORY', 'LEAVE CODE', 'HOURS/DAY', 'START DATE',
     'END DATE', 'TIME', 'EDOC #', 'APPROVAL DATE', 'APPROVING SGT', 'STATUS'],
  ].concat(rows),
});

const rec = (name, cat, code, hours, start, end) =>
  ['MIG-0001', name, cat, code, hours, start, end, '', '', '', '', 'IMPORTED'];

const read = (page, sheets) => page.evaluate((s) => readAnyLeaveBook(s), sheets);

exports.name = 'the new leave book reads as records rather than a calendar, and the old one still reads';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    // ---- a record is a run of days ------------------------------------------------------------
    const run = await read(page, [book([
      rec('BRAVO', 'REQUESTED LEAVE', 'CU8', 8, '2026-03-03', '2026-03-07'),
    ])]);
    t.softEq(run && run.length, 5, 'the 3rd to the 7th is five days, not one row');
    t.soft(run && run[0].date === '2026-03-03' && run[4].date === '2026-03-07',
      'and it runs from the start to the end inclusive',
      run && run.map((x) => x.date).join(','));
    t.softEq(run && run[0].type, 'CU8', 'the code is kept as the office writes it');
    t.softEq(run && run[0].hours, 8, 'with the hours from the sheet');

    // ---- the categories the book uses are the sections the app already knows -------------------
    const cats = await read(page, [book([
      rec('BRAVO', 'REQUESTED LEAVE', 'CU8', 8, '2026-03-03', '2026-03-03'),
      rec('CHARLIE', 'DISCRETIONARY', 'CU8', 8, '2026-03-03', '2026-03-03'),
      rec('DELTA', 'SUPERVISOR LEAVE', 'VA8', 8, '2026-03-03', '2026-03-03'),
      rec('ECHO', 'MARK-OFF', 'SK8', 8, '2026-03-03', '2026-03-03'),
    ])]);
    const kind = (n) => (cats.find((x) => x.name === n) || {}).section;
    t.softEq(kind('BRAVO'), 'leave', 'requested leave is leave');
    t.softEq(kind('CHARLIE'), 'leave', 'so is discretionary');
    t.softEq(kind('DELTA'), 'leave', 'and supervisor leave');
    t.softEq(kind('ECHO'), 'mark-off', 'a mark-off is a mark-off');
    t.softEq((cats.find((x) => x.name === 'ECHO') || {}).type, 'Sick (SK8)',
      'and a sick code is spelled out the way the rest of the app spells it');

    // ---- the awkward rows ---------------------------------------------------------------------
    const edge = await read(page, [book([
      rec('BRAVO', 'REQUESTED LEAVE', 'CU4', '', '2026-03-03', ''),
      rec('CHARLIE', 'REQUESTED LEAVE', 'CU8', 8, '2026-03-09', '2026-03-05'),
      rec('', 'REQUESTED LEAVE', 'CU8', 8, '2026-03-03', '2026-03-03'),
      rec('DELTA', 'REQUESTED LEAVE', 'CU8', 8, 'not a date', '2026-03-03'),
    ])]);
    const bravo = edge.filter((x) => x.name === 'BRAVO');
    t.softEq(bravo.length, 1, 'a record with no end date is one day');
    t.softEq(bravo[0] && bravo[0].hours, 4,
      'and with no hours in the column the code says how long it was');
    t.softEq(edge.filter((x) => x.name === 'CHARLIE').length, 1,
      'an end date before the start is one day rather than nothing or everything');
    t.soft(!edge.some((x) => !x.name), 'a row with no name is skipped');
    t.soft(!edge.some((x) => x.name === 'DELTA'), 'so is one with no usable start date');

    // ---- one mistyped year does not take the browser with it ----------------------------------
    const runaway = await read(page, [book([
      rec('BRAVO', 'REQUESTED LEAVE', 'CU8', 8, '2026-03-03', '2126-03-03'),
    ])]);
    t.soft(runaway.length <= 400,
      'a hundred-year end date is capped rather than spread day by day',
      String(runaway.length));

    // ---- read by heading, so a new column does not shift what is read -------------------------
    const moved = await page.evaluate(() => {
      const sheet = {
        name: 'LEAVE RECORDS',
        rows: [
          ['IMPORTED LEAVE HISTORY'], [],
          // Somebody has put SHIFT in front and moved everything along one.
          ['SHIFT', 'RECORD ID', 'EMPLOYEE NAME', 'CATEGORY', 'LEAVE CODE', 'HOURS/DAY',
           'START DATE', 'END DATE'],
          ['A', 'MIG-0001', 'BRAVO', 'MARK-OFF', 'SK8', 8, '2026-03-03', '2026-03-04'],
        ],
      };
      return readAnyLeaveBook([sheet]);
    });
    t.softEq(moved && moved.length, 2, 'a column inserted in front does not break the read');
    t.softEq(moved && moved[0].name, 'BRAVO', 'the name still comes from the name column');
    t.softEq(moved && moved[0].section, 'mark-off', 'and the category from the category column');

    // ---- a hidden sheet is still a sheet -------------------------------------------------------
    // The supervisors are meant to see three tabs, not seven, so LEAVE RECORDS gets hidden in
    // the workbook. Hiding is a display setting; the rows are still in the file.
    const buried = await read(page, [
      { name: 'MONTHLY LEAVE', rows: [['MONTHLY LEAVE']] },
      { name: 'ADD REQUEST', rows: [['ADD REQUEST']] },
      book([rec('BRAVO', 'MARK-OFF', 'SK8', 8, '2026-03-03', '2026-03-03')]),
    ]);
    t.softEq(buried && buried.length, 1, 'the records sheet is found wherever it sits in the book');

    // ---- and a workbook that is neither is still refused ---------------------------------------
    const nonsense = await read(page, [{ name: 'Sheet1', rows: [['a', 'b'], ['1', '2']] }]);
    t.softEq(nonsense, null, 'something that is not a leave book at all is not read as one');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the old calendar book still reads, for as long as the changeover takes ------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const old = await page.evaluate(() => {
      const rows = [];
      const put = (r, c, v) => { rows[r] = rows[r] || []; rows[r][c] = v; };
      put(0, 0, 3); put(0, 5, 4); put(0, 10, 5); put(0, 15, 6); put(0, 20, 7);
      put(1, 0, 'DISCRETIONARY');
      put(2, 0, 'BRAVO'); put(2, 1, 'CU8');
      put(3, 0, 'CHARLIE'); put(3, 1, 'VA8');
      for (let i = 0; i < rows.length; i++) {
        rows[i] = rows[i] || [];
        for (let c = 0; c < 35; c++) if (rows[i][c] === undefined) rows[i][c] = '';
      }
      return readAnyLeaveBook([{ name: 'MAR-2026', rows }]);
    });
    t.soft(old && old.length === 2, 'the month-per-sheet calendar is still read',
      JSON.stringify(old && old.slice(0, 2)));
    t.soft(old && old.every((x) => x.date === '2026-03-03'),
      'and the day under the band is still the date it means',
      JSON.stringify(old && old.map((x) => x.date)));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
