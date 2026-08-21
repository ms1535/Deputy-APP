'use strict';
// eDocs is where a deputy actually files for a day off. Nothing can link to it and nothing can
// read it, but its Reports > Calendar List view exports a clean table -- one row per request,
// with the employee, the dates, the type, the hours and which company they are on. A supervisor
// pulls ninety days, drops it in the shared folder over yesterday's copy, and the app reads it.
//
// The hard part is the status, because none of eDocs' statuses mean "this person is off":
//
//   InProgress   nobody has actioned it. It may be granted, it may come back denied.
//   Recommended  on its way to payroll. Granted, in practice.
//   Scheduled    training. Not leave, but not at post either.
//
// So only Recommended and Scheduled are read in, and what was left out is counted and reported,
// because "158 requests nobody has decided" is a thing worth knowing.
//
// The names here are invented. The real exports are not in this repo.

const { withApp, seed } = require('../lib');

const roster = seed({
  shifts: ['A Company', 'B Company'],
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'J HARGER', group: 'M/T', shift: 0 },
    { name: 'S HARGER', group: 'M/T', shift: 0 },
    { name: 'ADKINS', group: 'T/W', shift: 0 },
    { name: 'BRAVO', group: 'W/R', shift: 1 },
  ],
});

const HEAD = ['Employee', 'Type', 'Start Date', 'End Date', 'Description', 'Status', 'Shift',
              'Hours', 'Comp Earned', 'Created', 'Submitted', 'DOR'];
const row = (who, kind, start, end, what, status, shift, hours) =>
  [who, kind, start, end, what, status, shift, hours, '', '', '', ''];
const book = (rows) => [{ name: 'Sheet', rows: [HEAD].concat(rows) }];
const read = (page, rows) => page.evaluate((r) => {
  const out = readEdocsCalendar(r);
  return out ? { rows: out.slice(), skipped: out.skipped, window: out.window } : null;
}, book(rows));

exports.name = 'the eDocs export is read, and a request nobody has decided is not treated as leave';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    // ---- what counts and what does not ---------------------------------------------------------
    const got = await read(page, [
      row('ADKINS, DILLON', 'RFL', '2026-08-21 07:00', '2026-08-21 15:00', 'COMP', 'Recommended', '1', 8),
      row('BRAVO, ANNE', 'RFL', '2026-08-21 07:00', '2026-08-21 15:00', 'VACATION', 'InProgress', '2', 8),
      row('HARGER, STEPHEN', 'InternalTraining', '2026-09-25 07:30', '2026-09-25 15:30',
          '2026 LE In-Service', 'Scheduled', '1', ''),
      row('ADKINS, DILLON', 'ExternalTraining', '2026-09-28 07:00', '2026-09-28 17:00',
          'Conference', 'Archived', '1', 16),
    ]);

    const names = got.rows.map((r) => r.name);
    t.soft(names.includes('ADKINS, DILLON'), 'a Recommended request is read in', names.join(' | '));
    t.soft(names.includes('HARGER, STEPHEN'), 'so is a Scheduled training');
    t.soft(!names.includes('BRAVO, ANNE'),
      'a request nobody has actioned is NOT read in as leave -- it may come back denied');
    t.softEq(got.skipped.InProgress, 1, 'but it is counted, so the number can be reported');
    t.softEq(got.skipped.Archived, 1, 'and so is an archived one');

    const training = got.rows.find((r) => r.name === 'HARGER, STEPHEN');
    t.soft(training && /^Training/.test(training.type),
      'training is labelled as training rather than as leave', training && training.type);
    t.softEq(training && training.shiftNumber, 1, 'the company comes through as its number');

    // ---- the name is left exactly as eDocs writes it -------------------------------------------
    // "HARGER, STEPHEN" is what tells the two Hargers apart. Normalising it to "S HARGER" first
    // would throw away the first name that does the work.
    const matched = await page.evaluate(() => {
      const res = resolveName('HARGER, STEPHEN');
      const other = resolveName('HARGER, JAMES');
      return { one: res.deputy ? res.deputy.name : JSON.stringify(res),
               two: other.deputy ? other.deputy.name : JSON.stringify(other) };
    });
    t.softEq(matched.one, 'S HARGER', 'the first name settles which Harger it is');
    t.softEq(matched.two, 'J HARGER', 'and the other one too');

    // ---- hours: the column is a total, not a daily figure ---------------------------------------
    const hours = await read(page, [
      row('ADKINS, DILLON', 'RFL', '2026-08-21 07:00', '2026-08-21 11:00', 'COMP', 'Recommended', '1', 4),
      row('ADKINS, DILLON', 'RFL', '2026-10-19 07:00', '2026-10-25 15:00', 'VACATION', 'Recommended', '1', 40),
    ]);
    const halfDay = hours.rows.filter((r) => r.date === '2026-08-21');
    t.softEq(halfDay.length, 1, 'a single day is one row');
    t.softEq(halfDay[0] && halfDay[0].hours, 4,
      'and on a single day the total IS the daily figure, so a half day stays a half day');
    const week = hours.rows.filter((r) => r.date >= '2026-10-19' && r.date <= '2026-10-25');
    t.softEq(week.length, 7, 'a range is spread across its days');
    t.soft(week.every((r) => r.hours === 8),
      'each a full shift -- 40 hours over seven days is 5.7 a day, which is nothing',
      JSON.stringify(week.map((r) => r.hours)));

    // ---- a long absence carries its ledger, and a roll call sheet cannot ------------------------
    const ledger = await read(page, [
      row('ADKINS, DILLON', 'RFL', '2026-08-21 07:00', '2026-08-21 15:00',
          ' SICK LEAVE FAMILY 270.00 | VACATION 110.00 | COMP 44.00 ', 'Recommended', '1', 8),
    ]);
    t.softEq(ledger.rows[0] && ledger.rows[0].type, 'SICK LEAVE FAMILY',
      'the description is cut down to what it is, and the arithmetic left to eDocs');

    // ---- the window is what the rows actually cover ---------------------------------------------
    t.softEq(hours.window && hours.window.start, '2026-08-21', 'the window starts at the first day');
    t.softEq(hours.window && hours.window.end, '2026-10-25', 'and ends at the last');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a ninety-day refresh does not take the year with it ------------------------------------
  // This is the one that would destroy data quietly. A refresh clears what it is replacing; the
  // export only covers ninety days, so clearing the shift's whole leave to make room would erase
  // every historical entry, every morning, with nothing on screen to say so.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const dep = state.deputies.find((d) => d.name === 'ADKINS');
      state.leave = [
        { id: 'old', deputyId: dep.id, type: 'VA8', start: '2026-02-10', end: '2026-02-12',
          hours: 8, note: '', source: 'last year\'s book' },
        { id: 'mid', deputyId: dep.id, type: 'VA8', start: '2026-08-25', end: '2026-08-25',
          hours: 8, note: '', source: 'last year\'s book' },
      ];
      // The export runs 21st to 26th, so the 25th is inside the span it is replacing and
      // February is nowhere near it.
      importJakLeaveRows([
        { name: 'ADKINS, DILLON', type: 'COMP', hours: 8, date: '2026-08-21', section: 'leave' },
        { name: 'ADKINS, DILLON', type: 'COMP', hours: 8, date: '2026-08-26', section: 'leave' },
      ], 'eDocs', state.shifts[0].id);
      return {
        kept: state.leave.map((l) => l.id + '@' + l.start).sort(),
      };
    });
    t.soft(out.kept.some((x) => /^old@/.test(x)),
      'February is still there after an August refresh', JSON.stringify(out.kept));
    t.soft(!out.kept.some((x) => /^mid@/.test(x)),
      'while a day inside the refreshed span is replaced by what the export says');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
