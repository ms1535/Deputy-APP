'use strict';
// Getting the roster in. The quarterly sheet is the document everyone already reads, so pasting
// it in is the fastest way to a roster -- and every name has to land in the right days-off
// column, because that column is what decides whether they are in the building at all.
//
// The shape guarded here is the shape of the real sheet: a leading blank cell on the heading
// row, a numbered spot down the side, X for an open spot, and a supervisor row at the foot
// where one cell can hold two of them ("LT. REED  SGT. KISH").
//
// The names below are invented. The real roster is not committed to this repo.

const { withApp, seed } = require('../lib');

exports.name = 'the quarterly sheet pastes in and every name lands in the right column';

const GRID = [
  '\tM/T\tT/W\tW/R\tR/F\tF/S\tS/S\tS/M',
  '1\tALPHA\tBRAVO\tCHARLIE\tDELTA\tECHO\tFOXTROT\tGOLF',
  '2\tHOTEL\tINDIA\tJULIET\tKILO\tLIMA\tMIKE\tNOVEMBER',
  '3\tX\tX\tX\tOSCAR\tX\tPAPA\tQUEBEC',
  // The fifth cell holds two, the way the real sheet carries "LT. REED  SGT. KISH".
  '\tSGT. ROMEO\tSGT. SIERRA\tSGT. TANGO\tSGT. UNIFORM\tLT. VICTOR SGT. WHISKEY\tSGT. XRAY\tSGT. YANKEE',
].join('\n');

const paste = async (page, text, replace) => {
  await page.evaluate(() => { showTab('alignment'); pasteAlignment(); });
  await page.waitForSelector('#alText', { timeout: 5000 });
  await page.fill('#alText', text);
  await page.fill('#alQuarter', '3rd Quarter Realignment 06/29/26');
  if (replace === false) await page.uncheck('#alReplace');
  await page.evaluate(() => {
    const bs = document.querySelectorAll('#modalActions button');
    bs[bs.length - 1].click();
  });
  await page.waitForTimeout(400);
  // Dismiss the "what was read" summary.
  await page.evaluate(() => {
    const bs = document.querySelectorAll('#modalActions button');
    if (bs.length) bs[bs.length - 1].click();
  });
  await page.waitForTimeout(200);
};

exports.run = async (base, t) => {
  await withApp(base, { init: seed({ posts: [{ name: 'E5', min: 1 }] }) }, async (page, pageErrors) => {
    await paste(page, GRID);

    const got = await page.evaluate(() => ({
      names: state.deputies.filter((d) => !d.supervisor).map((d) => d.name).sort(),
      sups: state.deputies.filter((d) => d.supervisor).map((d) => d.name).sort(),
      quarter: state.quarter,
      byGroup: state.groups.reduce((acc, g) => {
        acc[g.name] = state.deputies.filter((d) => d.groupId === g.id && !d.supervisor)
          .sort((a, b) => a.groupSlot - b.groupSlot).map((d) => d.name);
        return acc;
      }, {}),
      // `slot` is seniority across the whole shift now; the number down the side of the
      // realignment sheet is `groupSlot`. Two different things that used to share a field.
      slotOf: (() => {
        const d = state.deputies.find((x) => x.name === 'OSCAR');
        return d ? d.groupSlot : null;
      })(),
    }));

    t.soft(got.names.length === 17, 'every name on the sheet is read in', 'got ' + got.names.length);
    t.soft(got.quarter === '3rd Quarter Realignment 06/29/26', 'the quarter is recorded', got.quarter);

    t.soft((got.byGroup['M/T'] || []).join(',') === 'ALPHA,HOTEL',
      'the M/T column lands in the M/T group in spot order', (got.byGroup['M/T'] || []).join(','));
    t.soft((got.byGroup['S/M'] || []).join(',') === 'GOLF,NOVEMBER,QUEBEC',
      'the last column lands in S/M', (got.byGroup['S/M'] || []).join(','));
    t.soft((got.byGroup['R/F'] || []).join(',') === 'DELTA,KILO,OSCAR',
      'a column with a third name keeps it', (got.byGroup['R/F'] || []).join(','));
    t.soft(got.slotOf === 3, 'the spot number down the side is kept', 'got ' + got.slotOf);

    t.soft(!got.names.includes('X'), 'X is an open spot, not a deputy called X');
    t.soft(got.sups.length === 8, 'all eight supervisors are read, including two in one cell',
      got.sups.join(','));
    t.soft(got.sups.includes('LT. VICTOR') && got.sups.includes('SGT. WHISKEY'),
      'a cell holding a lieutenant and a sergeant yields both', got.sups.join(','));

    // The days-off rotation has to actually work for the pasted names.
    const mon = await page.evaluate(() => {
      const day = buildDay('2026-08-10', state.shifts[0].id);
      return { rdo: day.offDuty.map((x) => x.dep.name).sort() };
    });
    t.soft(mon.rdo.includes('ALPHA') && mon.rdo.includes('HOTEL'),
      'the M/T names are off on a Monday', mon.rdo.join(','));
    t.soft(mon.rdo.includes('GOLF'), 'and so are the S/M names', mon.rdo.join(','));
    t.soft(!mon.rdo.includes('BRAVO'), 'while the T/W names are in', mon.rdo.join(','));

    // The headcount that gets held against the paper. It counts deputies only -- the sergeants
    // sit in a days-off column too, but the sheet's own "Deputies On Duty" line leaves them out,
    // and a number that cannot be compared to the paper is no use.
    const duty = await page.evaluate(() => {
      const deps = state.deputies.filter((d) => d.active && !d.supervisor);
      const inGroup = (n) => deps.filter((d) => groupName(d.groupId) === n).length;
      const row = onDutyByWeekday(state.shifts[0].id)[1];
      return {
        monday: row.onDuty,
        supervisors: row.supervisors,
        expected: deps.length - inGroup('M/T') - inGroup('S/M'),
        deputies: deps.length,
      };
    });
    t.soft(duty.deputies === 17, 'the seventeen deputies are counted apart from the sergeants',
      'got ' + duty.deputies);
    t.soft(duty.monday === duty.expected,
      'Monday on duty is the deputies less the M/T and S/M groups',
      'got ' + duty.monday + ', expected ' + duty.expected);
    t.soft(duty.supervisors === 6, 'and the supervisors are counted on their own line',
      'got ' + duty.supervisors);

    // A sergeant runs the shift rather than standing a post, so having no post is normal for
    // them. Counting them as unplaced put six names in a warning every single day, and a
    // warning that is always there is one nobody reads.
    // (The deputies genuinely have no standing post yet -- the sheet does not carry posts, and
    // setting them is the next step. They belong in the warning. The sergeants do not.)
    const unplaced = await page.evaluate(() =>
      buildDay('2026-08-12', state.shifts[0].id).unassigned.map((x) => x.dep.name));
    t.soft(!unplaced.some((n) => /^(SGT|LT)\./.test(n)),
      'supervisors do not show up as people with no post', unplaced.join(','));
    t.soft(unplaced.length > 0,
      'while deputies who have not been given a standing post still do', unplaced.join(','));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a realignment keeps what the sheet does not say -----------------------------------
  // A quarterly realignment moves people between days-off groups. It does not retrain them and
  // it does not un-assign them from their post, so both have to survive the paste.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'S/S', post: 'E5', certs: ['Transport'] }],
    }),
  }, async (page) => {
    await paste(page, GRID);
    const alpha = await page.evaluate(() => {
      const d = state.deputies.find((x) => x.name === 'ALPHA');
      return d ? { group: groupName(d.groupId), post: postName(d.standingPostId), certs: d.certs } : null;
    });
    t.soft(!!alpha, 'the deputy survives the realignment');
    t.soft(alpha.group === 'M/T', 'and moves to the group the new sheet puts them in', alpha.group);
    t.soft(alpha.post === 'E5', 'while keeping their standing post', alpha.post);
    t.soft((alpha.certs || []).join(',') === 'Transport', 'and their certifications',
      (alpha.certs || []).join(','));
  });

  // ---- rubbish in is refused rather than half-read ---------------------------------------
  await withApp(base, { init: seed({}) }, async (page) => {
    await page.evaluate(() => {
      window.__err = null;
      const r = parseAlignment('this is not a realignment sheet\njust some words');
      window.__err = r.error || null;
    });
    const err = await page.evaluate(() => window.__err);
    t.soft(!!err, 'text that is not a realignment sheet is refused');
    t.soft(/days-off pairs/.test(err || ''), 'and says what it was looking for', err);

    const empty = await page.evaluate(() =>
      (parseAlignment('\tM/T\tT/W\tW/R\n') || {}).error || null);
    t.soft(!!empty, 'a heading row with nothing under it is refused too', empty);
  });
};
