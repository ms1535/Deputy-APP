'use strict';
// Two sheets describe the same shift and neither replaces the other. The quarterly realignment
// says which days-off column somebody is in; the seniority list says what order they are in, what
// their badge number is, and what they are actually called.
//
// Order is not decoration -- it decides who picks their days off first, which is a union matter,
// and until now it came from whatever order names happened to be pasted in.
//
// And new people arrive on this list first. Somebody starting on Monday is on the seniority list
// and will not be on a realignment sheet until the next quarter, so this has to be able to add,
// not only reorder. What it cannot know is their days off.
//
// The names here are invented. The real list is not in this repo.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'CHRISTIE', group: 'M/T', slot: 40 },
    { name: 'J HARGER', group: 'T/W', slot: 88 },
    { name: 'S HARGER', group: 'W/R', slot: 5 },
    { name: 'GONE AWAY', group: 'R/F', slot: 1 },
  ],
});

const LIST = [
  ['JAK A CO. SENIORITY LIST - 08/24/2026'],
  [1, 'CHRISTIE', 'MICHAEL', 725, 'DEPUTY 2 POTC RET.'],
  [2, 'HARGER', 'JAMES', 1444, 'DEPUTY 2 POTC'],
  [3, 'HARGER', 'STEPHEN', 1725, 'DEPUTY 2 POTC'],
  [4, 'NJIFOR-FONTEM', 'CHRISTIAN', 1741, 'DEPUTY 1'],
  [5, 'MATNEY', 'JAZMINE', 1790, 'DEPUTY 1 NON POTC'],
];

const plan = (page, rows) => page.evaluate((r) => {
  const parsed = parseSeniority(r);
  if (parsed.error) return { error: parsed.error };
  const p = seniorityPlan(parsed);
  return { read: parsed.people.length,
           matched: p.matched.map((m) => m.p.name + ' -> ' + m.dep.name),
           fresh: p.fresh.map((x) => x.name),
           ambiguous: p.ambiguous.map((a) => a.p.name + ' | ' + a.why),
           missing: p.missing.map((d) => d.name) };
}, rows);

exports.name = 'the roster can be put in seniority order, and a new starter can be added from it';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const got = await plan(page, LIST);
    t.softEq(got.read, 5, 'the list is read past its title row');
    t.soft(got.matched.includes('HARGER, JAMES -> J HARGER'),
      'the first name settles which Harger is which', JSON.stringify(got.matched));
    t.soft(got.matched.includes('HARGER, STEPHEN -> S HARGER'), 'both of them');
    t.softEq(got.fresh.length, 2, 'the two who are not on the roster are new', JSON.stringify(got.fresh));
    t.soft(got.missing.includes('GONE AWAY'),
      'and somebody on the roster who is not on the list is reported, not deleted');

    // ---- what it writes ------------------------------------------------------------------------
    const after = await page.evaluate((rows) => {
      const p = seniorityPlan(parseSeniority(rows));
      const out = applySeniority(p, true);
      const find = (n) => state.deputies.find((d) => d.name === n);
      return { out,
               christie: (() => { const d = find('CHRISTIE');
                 return d.slot + '|' + d.badge + '|' + d.rank; })(),
               harger: (() => { const d = find('J HARGER'); return d.slot + '|' + d.badge; })(),
               added: state.deputies.filter((d) => /NJIFOR|MATNEY/.test(d.name))
                 .map((d) => d.name + '|' + d.slot + '|' + (d.groupId || 'no group')),
               total: state.deputies.length };
    }, LIST);

    t.softEq(after.christie, '1|725|DEPUTY 2 POTC RET.',
      'a matched deputy takes their place, badge and title from the list');
    t.softEq(after.harger, '2|1444', 'and the order comes from the list, not from the paste order');
    t.softEq(after.out.added, 2, 'the new starters are added');
    t.soft(after.added.every((x) => /no group$/.test(x)),
      'with no days off, because that is the realignment\'s job and not this list\'s',
      JSON.stringify(after.added));
    t.softEq(after.total, 6, 'nobody was removed to make room');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- two people on the list, one name on the roster ------------------------------------------
  // The real list holds FIELDS, XAVIER and FIELDS, BRAD. A roster carrying one bare "FIELDS" used
  // to match both, and whoever came second won -- so one of them quietly took the other's badge,
  // rank and place in the order, and the one who lost was never added.
  await withApp(base, {
    init: seed({ posts: [{ name: 'E5', min: 1 }],
                 deputies: [{ name: 'FIELDS', group: 'M/T', slot: 9 }] }),
  }, async (page, pageErrors) => {
    const got = await plan(page, [
      ['SENIORITY LIST'],
      [16, 'FIELDS', 'XAVIER', 1350, 'DEPUTY 2 NON POTC'],
      [92, 'FIELDS', 'BRAD', 1803, 'DEPUTY 2'],
      [40, 'ALPHA', 'ANNE', 1000, 'DEPUTY 1'],
    ]);
    t.softEq(got.matched.length, 0, 'neither Fields is applied on a guess');
    t.softEq(got.ambiguous.length, 2, 'both are handed back unsettled', JSON.stringify(got.ambiguous));
    t.soft(got.ambiguous[0] && /XAVIER and FIELDS, BRAD|BRAD and FIELDS, XAVIER/.test(got.ambiguous[0]),
      'and the message names the two it is caught between', got.ambiguous[0]);
    t.soft(!got.missing.includes('FIELDS'),
      'somebody waiting on a decision is not also reported as absent from the list');

    const untouched = await page.evaluate((rows) => {
      applySeniority(seniorityPlan(parseSeniority(rows)), true);
      const d = state.deputies.find((x) => x.name === 'FIELDS');
      return d.slot + '|' + (d.badge || 'no badge');
    }, [['SENIORITY LIST'], [16, 'FIELDS', 'XAVIER', 1350, 'DEPUTY 2 NON POTC'],
        [92, 'FIELDS', 'BRAD', 1803, 'DEPUTY 2'], [40, 'ALPHA', 'ANNE', 1000, 'DEPUTY 1']]);
    t.softEq(untouched, '9|no badge', 'and the deputy on the roster is left exactly as they were');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a deputy with no days off would count as working every day -------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const warned = await page.evaluate((rows) => {
      applySeniority(seniorityPlan(parseSeniority(rows)), true);
      showTab('roster');
      renderAll();
      return document.getElementById('pane-roster').textContent.replace(/\s+/g, ' ');
    }, LIST);
    t.soft(/2 deputies have no days off set/.test(warned),
      'the Roster tab says who has no days off yet', warned.slice(0, 200));
    t.soft(/count as working every day/.test(warned),
      'and what that does to the board if it is left');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- POTC is the outside-run certification, and NON POTC contains POTC -----------------------
  // The obvious test certifies the 34 people on the real list who are explicitly not certified.
  // And a title that says neither must leave the deputy alone: 24 of the real 93 say only
  // "DEPUTY 1" or "DEPUTY 2", and writing false over those would strip a certification somebody
  // set by hand -- the deputy would stop being offered runs with nothing on screen to say why.
  await withApp(base, {
    init: seed({ posts: [{ name: 'E5', min: 1 }], deputies: [
      { name: 'ALPHA', group: 'M/T', slot: 1, certified: false },
      { name: 'BRAVO', group: 'T/W', slot: 2, certified: false },
      { name: 'CHARLIE', group: 'W/R', slot: 3, certified: true },
      { name: 'DELTA', group: 'R/F', slot: 4, certified: true },
    ] }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const rows = [
        ['SENIORITY LIST'],
        [1, 'ALPHA', 'ANNE', 100, 'DEPUTY 2 POTC'],
        [2, 'BRAVO', 'BEN', 200, 'DEPUTY 2 NON POTC'],
        [3, 'CHARLIE', 'CARL', 300, 'DEPUTY 1'],
        [4, 'DELTA', 'DAWN', 400, 'DEPUTY 2 POTC RET.'],
      ];
      const res = applySeniority(seniorityPlan(parseSeniority(rows)), false);
      const of = (n) => state.deputies.find((d) => d.name === n).certified;
      return { res, alpha: of('ALPHA'), bravo: of('BRAVO'),
               charlie: of('CHARLIE'), delta: of('DELTA') };
    });

    t.softEq(out.alpha, true, 'POTC certifies for outside runs');
    t.softEq(out.bravo, false, 'NON POTC does not -- even though the words contain POTC');
    t.softEq(out.charlie, true,
      'a title that says neither leaves the deputy exactly as they were');
    t.softEq(out.delta, true, 'POTC RET. still reads as certified');
    t.softEq(out.res.certOn, 1, 'one turned on');
    t.softEq(out.res.certOff, 0, 'nobody wrongly turned off');
    t.softEq(out.res.certQuiet, 1, 'and one left alone because the list is silent about them');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- something that is not a seniority list ---------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const err = await page.evaluate(() =>
      (parseSeniority([['just'], ['some'], ['words']]) || {}).error);
    t.soft(!!err, 'a sheet that is not a seniority list is refused rather than half-read', err);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
