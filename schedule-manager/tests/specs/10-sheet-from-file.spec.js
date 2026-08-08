'use strict';
// Loading the quarterly sheet out of the file it already lives in.
//
// The first cut of this app could only take the grid as pasted text, and the supervisor could
// not get their roster in at all -- the sheet is a Word document. Everything here is about the
// gap between "the parser works" and "the person holding the file can use it".
//
// The footer check is the one that has already bitten: the "Deputies On Duty" line sits under
// the grid in the same columns, so a parser that takes any unnumbered row positionally reads it
// as seven more deputies, named MONDAY 63, TUESDAY 64 and so on. That produced a roster that was
// out by exactly one per column and an on-duty count that looked almost right.

const { withApp, seed } = require('../lib');

exports.name = 'the quarterly sheet loads out of the file it lives in';

// An RTF table is text, then \cell between cells and \row between rows. This is the shape a
// Word document actually arrives in, footer line and all.
const RTF = [
  '{\\rtf1\\ansi',
  '\\cell M/T\\cell T/W\\cell W/R\\cell S/M\\cell\\row',
  '1\\cell ALPHA\\cell BRAVO\\cell CHARLIE\\cell DELTA\\cell\\row',
  '2\\cell ECHO\\cell FOXTROT\\cell GOLF\\cell HOTEL\\cell\\row',
  '3\\cell X\\cell X\\cell INDIA\\cell LTON\\cell\\row',
  '\\cell SGT . OSGOOD\\cell SGT. GILCHRIST\\cell LT. REEDER SGT. KIRBY\\cell SGT. YOUNGBLOOD\\cell\\row',
  'Deputies On Duty\\cell MONDAY 63\\cell TUESDAY 64\\cell WEDNESDAY 64\\cell SUNDAY 62\\cell\\row',
  '}',
].join('\n');

exports.run = async (base, t) => {
  await withApp(base, { init: seed({ posts: [{ name: 'E5', min: 1 }] }) }, async (page, pageErrors) => {
    const got = await page.evaluate((rtf) => {
      const rows = rtfToRows(rtf);
      const parsed = parseAlignment(rows);
      if (parsed.error) return { error: parsed.error };
      return {
        cols: parsed.cols,
        nameCount: parsed.nameCount,
        names: parsed.rows.reduce((acc, r) => acc.concat(Object.values(r.byCol)), []).sort(),
        sups: Object.values(parsed.sups).join(';').split(';').filter(Boolean).sort(),
        maxSlot: parsed.maxSlot,
      };
    }, RTF);

    t.soft(!got.error, 'a Word table in RTF reads without being pasted anywhere', got.error);
    if (got.error) return;

    t.soft(got.cols.join(',') === 'M/T,T/W,W/R,S/M', 'the days-off columns come through',
      got.cols.join(','));
    // Four, four, then two -- the third row has two X marks in it.
    t.soft(got.nameCount === 10, 'ten names, which is what is on the grid', 'got ' + got.nameCount);

    // The bug this spec exists for.
    t.soft(!got.names.some((n) => /MONDAY|TUESDAY|WEDNESDAY|SUNDAY|Duty/i.test(n)),
      'the "Deputies On Duty" line at the foot is not read as a row of deputies',
      got.names.join(','));
    t.soft(!got.names.some((n) => /^\d+$/.test(n)), 'and neither are the headcounts',
      got.names.join(','));

    t.soft(!got.names.includes('X'), 'X is an open spot, not a deputy called X', got.names.join(','));
    t.soft(got.maxSlot === 3, 'the number of spots per column comes off the grid', 'got ' + got.maxSlot);

    // A sheet that has been through RTF writes "SGT . OSBORN". The roster should not carry the
    // document's spacing around forever.
    t.soft(got.sups.includes('SGT. OSGOOD'), 'a rank with a stray space is tidied up',
      got.sups.join(','));
    t.soft(got.sups.length === 5, 'all five supervisors, including two sharing a cell',
      got.sups.join(','));
    t.soft(got.sups.includes('LT. REEDER') && got.sups.includes('SGT. KIRBY'),
      'the shared cell yields both', got.sups.join(','));

    // "LTON" starts with LT. It is a deputy, and its row is a row of deputies.
    t.soft(got.names.includes('LTON'),
      'a surname that begins with a rank is still read as a deputy', got.names.join(','));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a sheet with no number column ------------------------------------------------------
  // Only as a fallback, and only when there are no numbered rows at all -- taking unnumbered
  // rows positionally is what read the footer as deputies.
  await withApp(base, { init: seed({}) }, async (page) => {
    const got = await page.evaluate(() => {
      const parsed = parseAlignment([
        ['M/T', 'T/W', 'W/R'],
        ['ALPHA', 'BRAVO', 'CHARLIE'],
        ['ECHO', 'FOXTROT', 'GOLF'],
        ['Deputies On Duty', 'MONDAY 12', 'TUESDAY 13'],
      ]);
      return parsed.error ? { error: parsed.error }
        : { count: parsed.nameCount,
            names: parsed.rows.reduce((a, r) => a.concat(Object.values(r.byCol)), []).sort() };
    });
    t.soft(!got.error, 'a grid with no spot-number column still reads', got.error);
    t.soft(got.count === 6, 'all six names', 'got ' + got.count + ': ' + (got.names || []).join(','));
    t.soft(!(got.names || []).some((n) => /MONDAY|Duty/i.test(n)),
      'and the footer is still kept out of it', (got.names || []).join(','));
  });

  // ---- what it says when it cannot read the file -------------------------------------------
  // A refusal has to say what it was looking for and what it got, or there is nowhere to go.
  await withApp(base, { init: seed({}) }, async (page) => {
    const err = await page.evaluate(() =>
      (parseAlignment('Franklin County Sheriff\'s Office\n3rd Quarter Realignment\n') || {}).error);
    t.soft(!!err, 'a document with no grid in it is refused');
    t.soft(/M\/T/.test(err || ''), 'the message says what a heading row looks like', err);
    t.soft(/Franklin|Realignment/.test(err || ''),
      'and shows what it read instead, so there is something to go on', err);

    const empty = await page.evaluate(() => (parseAlignment([]) || {}).error);
    t.soft(!!empty, 'an empty file is refused too', empty);
  });

  // ---- the leave book waits for the roster --------------------------------------------------
  // Leave is recorded against a person. With no roster the tab used to offer a button that
  // refused when pressed; it should say so up front and point at the fix.
  await withApp(base, { init: seed({ posts: [{ name: 'E5', min: 1 }] }) }, async (page) => {
    await page.evaluate(() => showTab('leave'));
    await page.waitForTimeout(150);
    const text = await page.evaluate(() => document.getElementById('pane-leave').textContent);
    t.soft(/roster has to come first/i.test(text),
      'the leave book says the roster comes first', text.slice(0, 140));
    t.soft(/Realignment/.test(text), 'and points at where to do it', text.slice(0, 140));
  });
};
