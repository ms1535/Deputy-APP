'use strict';
// The daily leave book, as it is actually kept: a wall calendar, one sheet per month, a band
// per week, seven days across, five columns per day (name, code, EDOC#, date, sergeant). Under
// each week the same five sections repeat.
//
// The first importer assumed a flat list with a heading row -- Name, Type, Start, End. Nothing
// in the real book looks like that, so it read nothing at all.
//
// Three things here would be silently wrong rather than obviously wrong, which is why they are
// each pinned:
//
//   * The month rollover. An August page opens on the 27th of July. Reading that as 27 August
//     files a week of absences three days into the future, and the day it is wrong about is a
//     day that looks fully staffed.
//   * The hours in the tail of the code. CU8 is the whole shift, CU4 is half of it. Treating a
//     four-hour comp day as a whole day empties a post that is not empty and sends the
//     supervisor chasing overtime nobody needs.
//   * SUPERVISORS ON-DUTY is not leave. It is a note of who is supervising, written in the same
//     columns as everything else. Importing it marks the supervisors off on the days they are
//     actually in.
//
// The names here are invented.

const { withApp, seed } = require('../lib');

exports.name = 'the leave book reads as the calendar it actually is';

// A week band, laid out the way the real sheet lays one out.
const DAYS = 7, W = 5;
const at = (row, day, vals) => { vals.forEach((v, i) => { row[day * W + i] = v; }); return row; };
const blank = () => new Array(DAYS * W).fill('');
const across = (label) => { const r = blank(); for (let d = 0; d < DAYS; d++) r[d * W] = label; return r; };

// Monday 27 July 2026 through Sunday 2 August 2026 -- the first band of an August page.
const dayNumbers = () => {
  const r = blank();
  [27, 28, 29, 30, 31, 1, 2].forEach((n, d) => { r[d * W] = String(n); });
  return r;
};

const AUG = {
  name: 'AUG-2026',
  rows: [
    ['AUGUST - 2026'],
    dayNumbers(),
    across('DISCRETIONARY (4)'),
    at(blank(), 0, ['ALPHA', 'CU8', '1807417', '46000', 'S36']),
    at(at(blank(), 0, ['BRAVO', 'CU4', '1807418']), 5, ['CHARLIE', 'PVA8', '1807419']),
    across('REQUESTED LEAVE'),
    at(blank(), 6, ['DELTA', 'VA8', '1807420']),
    at(blank(), 0, ['NO MORE LEAVE - 96 HOURS (CONTRACT - SECTION 21.7)']),
    across('SUPERVISORS ON-DUTY'),
    at(blank(), 0, ['YO / OS / LY / ST']),
    at(blank(), 1, ['SGT. OSGOOD']),
    across("MARK-OFF'S"),
    at(blank(), 0, ['ECHO', 'FMS8', '1817368']),
    at(blank(), 0, ['FOXTROT', 'SK1.5']),
  ],
};

const roster = {
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'S/S', post: 'E5' },     // works Mon 27 Jul
    { name: 'BRAVO', group: 'S/S', post: 'E5' },
    { name: 'CHARLIE', group: 'S/S', post: 'E5' },
    { name: 'DELTA', group: 'M/T', post: 'E5' },
    { name: 'ECHO', group: 'S/S', post: 'E5' },
    { name: 'FOXTROT', group: 'S/S', post: 'E5' },
    { name: 'SGT. OSGOOD', group: 'S/S', supervisor: true },
  ],
};

const readBook = (page, sheets) => page.evaluate((s) => {
  const rows = readJakLeaveBook(s);
  return { entries: rows || [], isCalendar: rows !== null };
}, sheets);

exports.run = async (base, t) => {
  await withApp(base, { init: seed(roster) }, async (page, pageErrors) => {
    const got = await readBook(page, [AUG]);

    t.soft(got.isCalendar, 'the book is recognised as a calendar rather than a flat list');

    const byName = (n) => got.entries.filter((e) => e.name === n);

    // ---- the month rollover -------------------------------------------------------------
    // Column 0 of this band is Monday the 27th of JULY, on the AUGUST page.
    t.soft((byName('ALPHA')[0] || {}).date === '2026-07-27',
      'a day at the head of an August page belongs to July', (byName('ALPHA')[0] || {}).date);
    t.soft((byName('CHARLIE')[0] || {}).date === '2026-08-01',
      'and the day after the numbers reset belongs to August', (byName('CHARLIE')[0] || {}).date);
    t.soft((byName('DELTA')[0] || {}).date === '2026-08-02',
      'through to the end of the band', (byName('DELTA')[0] || {}).date);

    // ---- the sections ---------------------------------------------------------------------
    t.soft(byName('ALPHA').length === 1, 'the discretionary section is read');
    t.soft(byName('DELTA').length === 1, 'so is requested leave');
    t.soft(byName('ECHO').length === 1,
      'so are the mark-offs -- somebody ringing in sick is an absence, and leaving the section '
      + 'out shows a deputy as present who is at home');
    t.soft(!got.entries.some((e) => /OSGOOD/.test(e.name)),
      'but "supervisors on-duty" is not leave and is never imported',
      JSON.stringify(got.entries.filter((e) => /OSGOOD/.test(e.name))));
    t.soft(!got.entries.some((e) => /NO MORE LEAVE/i.test(e.name)),
      'a note written in a name column is not read as a person');
    t.soft(!got.entries.some((e) => e.name.includes(' / ')),
      'and neither is a row of supervisor initials');

    // ---- the hours in the tail of the code ------------------------------------------------
    t.soft((byName('ALPHA')[0] || {}).hours === 8, 'CU8 is a whole shift',
      String((byName('ALPHA')[0] || {}).hours));
    t.soft((byName('BRAVO')[0] || {}).hours === 4, 'CU4 is half of one',
      String((byName('BRAVO')[0] || {}).hours));
    t.soft((byName('FOXTROT')[0] || {}).hours === 1.5, 'SK1.5 is an hour and a half',
      String((byName('FOXTROT')[0] || {}).hours));
    t.soft((byName('ALPHA')[0] || {}).type === 'CU8',
      'the code is kept exactly as written -- that is what the supervisor reads');
    

    const codeOnly = await page.evaluate(() => [
      decodeLeaveCode('RDO').hours, decodeLeaveCode('FMLA').hours,
      decodeLeaveCode('VA.5').hours, decodeLeaveCode('CU2.75').hours,
    ]);
    t.soft(codeOnly[0] === 8 && codeOnly[1] === 8,
      'a code with no number on it means the whole shift', JSON.stringify(codeOnly));
    t.soft(codeOnly[2] === 0.5 && codeOnly[3] === 2.75,
      'and a fractional tail is read as written', JSON.stringify(codeOnly));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a part day does not empty a post ---------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    const out = await page.evaluate(() => {
      const dep = (n) => state.deputies.find((x) => x.name === n).id;
      const p = state.posts[0].id;
      state.posts[0].min = { [state.shifts[0].id]: 2 };
      state.leave = [
        { id: 'a', deputyId: dep('ALPHA'), type: 'CU4', start: '2026-07-27', end: '2026-07-27',
          hours: 4, category: 'Discretionary', note: '', source: 'test' },
        { id: 'b', deputyId: dep('BRAVO'), type: 'CU8', start: '2026-07-27', end: '2026-07-27',
          hours: 8, category: 'Discretionary', note: '', source: 'test' },
      ];
      const day = buildDay('2026-07-27', state.shifts[0].id);
      const b = day.byPost.find((x) => x.post.id === p);
      return {
        working: day.working.map((x) => x.dep.name).sort(),
        onLeave: day.onLeave.map((x) => x.dep.name),
        filled: b.filled, gap: b.gap, away: b.away,
        partOf: (day.working.find((x) => x.dep.name === 'ALPHA') || {}).partLeave,
      };
    });

    t.soft(out.working.includes('ALPHA'),
      'a four-hour comp day leaves the deputy at work for the rest of it', out.working.join(','));
    t.soft(!out.onLeave.includes('ALPHA'), 'so they are not listed as away for the day');
    t.soft((out.partOf || []).length === 1 && out.partOf[0].hours === 4,
      'the part-day is carried on them so it can be shown', JSON.stringify(out.partOf));
    t.soft(!out.working.includes('BRAVO'), 'while a whole-shift code does take them out');
    t.soft(out.onLeave.includes('BRAVO'), 'and puts them in the leave list');
    t.soft(out.away.some((a) => /BRAVO/.test(a)),
      'the post says the whole-day absence is why it is short', out.away.join('; '));
    t.soft(!out.away.some((a) => /ALPHA/.test(a)),
      'and does not blame the deputy who is standing on it', out.away.join('; '));
  });

  // ---- "back on" has to walk the run ------------------------------------------------------
  // The book writes one line per day, so a week off is seven lines. Reading the return date off
  // the end of one line tells the supervisor somebody is in tomorrow when they are away all
  // week -- and it is the kind of wrong that gets found out at 6am.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      // Off Saturday and Sunday, so a run ending Friday does not mean back on Saturday.
      deputies: [{ name: 'ALPHA', group: 'S/S', post: 'E5' }],
    }),
  }, async (page) => {
    const out = await page.evaluate(() => {
      const id = state.deputies[0].id;
      const day = (d, hours) => ({ id: 'l' + d, deputyId: id, type: 'VA8', start: d, end: d,
        hours, category: 'Requested', note: '', source: 't' });
      // Wednesday 12th through Friday 14th of August 2026, one line each.
      state.leave = [day('2026-08-12', 8), day('2026-08-13', 8), day('2026-08-14', 8)];
      const wed = backOnAfter(id, '2026-08-12');

      // A part day in the middle is not an absence, so the run stops there.
      state.leave = [day('2026-08-12', 8), day('2026-08-13', 4)];
      const stops = backOnAfter(id, '2026-08-12');
      return { wed, stops };
    });

    t.softEq(out.wed, '2026-08-17',
      'a run of single-day lines is walked to the end, and past the weekend they are off');
    t.softEq(out.stops, '2026-08-13',
      'a part day is not an absence, so the run ends there');
  });

  // ---- names, and the three ways matching fails -------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [
        { name: 'G WILLIAMS', group: 'M/T' }, { name: 'ZALIPKSI', group: 'M/T' },
        { name: 'BALLARD', group: 'M/T' }, { name: 'J MERIDIAN', group: 'M/T' },
        { name: 'S MERIDIAN', group: 'M/T' }, { name: 'H PERNIA-SMITH', group: 'M/T' },
        { name: 'J PERNIA-JONES', group: 'M/T' },
      ],
    }),
  }, async (page) => {
    const resolve = (n) => page.evaluate((x) => {
      const r = resolveName(x);
      return { name: r.deputy ? r.deputy.name : null, ambiguous: r.ambiguous || null, near: r.near || null };
    }, n);

    // Surname first or initial first -- the two documents do not agree with each other.
    t.softEq((await resolve('WILLIAMS G')).name, 'G WILLIAMS',
      'a surname written before the initial still finds the deputy');
    t.softEq((await resolve('G WILLIAMS')).name, 'G WILLIAMS', 'and so does the other order');

    t.softEq((await resolve('PERNIA, H')).name, 'H PERNIA-SMITH',
      'a Leave Book base surname and initial match the correct hyphenated roster name');
    const hyphenAmbiguous = await resolve('PERNIA');
    t.soft(hyphenAmbiguous.name === null && (hyphenAmbiguous.ambiguous || []).length === 2,
      'a shared base surname without an initial remains ambiguous instead of guessing',
      JSON.stringify(hyphenAmbiguous));

    // A transposition is one edit, and worth suggesting.
    const z = await resolve('ZALIPSKI');
    t.soft(z.name === null && z.near === 'ZALIPKSI',
      'two letters swapped is offered as a suggestion, not applied', JSON.stringify(z));

    // Two substitutions apart is where different people live.
    const p = await resolve('POLLARD');
    t.soft(p.name === null && p.near === null,
      'a name two edits from somebody else is left alone rather than guessed',
      JSON.stringify(p));

    // A shared surname with no initial cannot be resolved by anybody but a person.
    const m = await resolve('MERIDIAN');
    t.soft(m.name === null && (m.ambiguous || []).length === 2,
      'a shared surname is reported as ambiguous, naming both', JSON.stringify(m));
    t.softEq((await resolve('J MERIDIAN')).name, 'J MERIDIAN', 'an initial settles it');
  });

  // ---- importing the same book twice --------------------------------------------------------
  // The book gets re-issued as the month fills in, so it is imported over and over. A second
  // run has to refresh the records from that file rather than stack a second copy on top --
  // and it must not touch leave that was typed in by hand or came from another file.
  await withApp(base, { init: seed(roster) }, async (page) => {
    const twice = await page.evaluate((sheets) => {
      state.leave = [{ id: 'byhand', deputyId: state.deputies[0].id, type: 'VA8',
        start: '2026-09-01', end: '2026-09-01', hours: 8, note: '', source: 'entered by hand' }];
      const rows = readJakLeaveBook(sheets);
      const first = importJakLeaveRows(rows, 'book.xlsx').added;
      const afterFirst = state.leave.length;
      importJakLeaveRows(readJakLeaveBook(sheets), 'book.xlsx');
      return {
        first, afterFirst, afterSecond: state.leave.length,
        handKept: state.leave.some((l) => l.id === 'byhand'),
      };
    }, [AUG]);

    t.soft(twice.first > 0, 'the first run reads the book', String(twice.first));
    t.soft(twice.afterSecond === twice.afterFirst,
      'running it again refreshes rather than doubling the book',
      twice.afterFirst + ' -> ' + twice.afterSecond);
    t.soft(twice.handKept, 'and leave entered by hand is left alone');
  });

  // ---- a gap in one day's column is not the end of the section -------------------------------
  // The days do not run out together: Monday can have four people off and Tuesday nine. Reading
  // a blank cell as the end of the section dropped everything below the first short day.
  await withApp(base, { init: seed(roster) }, async (page) => {
    const RAGGED = {
      name: 'AUG-2026',
      rows: [
        ['AUGUST - 2026'],
        dayNumbers(),
        across('DISCRETIONARY (4)'),
        at(at(blank(), 0, ['ALPHA', 'CU8']), 1, ['BRAVO', 'CU8']),
        at(blank(), 1, ['CHARLIE', 'CU8']),          // day 0 is blank here
        at(at(blank(), 0, ['DELTA', 'CU8']), 1, ['ECHO', 'CU8']),
      ],
    };
    const got = await readBook(page, [RAGGED]);
    const names = got.entries.map((e) => e.name).sort();
    t.soft(names.join(',') === 'ALPHA,BRAVO,CHARLIE,DELTA,ECHO',
      'a blank cell mid-column does not truncate the rest of the section', names.join(','));
    t.soft(got.entries.some((e) => e.name === 'DELTA' && e.date === '2026-07-27'),
      'the entry below the gap keeps its own day',
      JSON.stringify(got.entries.find((e) => e.name === 'DELTA')));
  });
};
