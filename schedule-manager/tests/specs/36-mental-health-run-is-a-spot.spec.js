'use strict';
// The form prints its own line at the foot of Outside Runs: "Tuesday and Thursday / Mental Health
// Run", with a deputy box beside it. That line is a SPOT, not a journey. Whoever is on it will
// most likely make several runs that day, so there is no one inmate and no one destination to
// write against it -- which is exactly what the app used to insist on.
//
// What it did instead: took one of the five numbered run rows above, labelled it "Mental Health
// Transport", and asked whoever placed a deputy there to name an inmate and a destination first.
// So the sheet carried the heading twice, two lines apart; a row the sheet needs for real runs was
// spent; and the line the form actually prints for this came out blank every time.
//
// Now the deputies go on the form's own line, however many of them there are, and nothing is asked
// about inmates.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const sheet = async (page) => page.evaluate(async () => {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(
    (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
    'application/xml');
  const rows = wordTableRows(doc);
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const cells = (i) => Array.from(rows[i].children).filter((n) => n.localName === 'tc');
  const mhCell = cells(54)[5];
  const spacing = rows[54].getElementsByTagNameNS(ns, 'spacing')[0];
  return {
    runRows: [49, 50, 51, 52, 53]
      .map((i) => cells(i).map((c) => (c.textContent || '').trim()).join('|'))
      .filter((line) => line.replace(/\|/g, '').trim()),
    mhLabels: [3, 4].map((c) => (cells(54)[c].textContent || '').trim()),
    mhDeputies: (mhCell.textContent || '').trim(),
    mhMayWrap: mhCell.getElementsByTagNameNS(ns, 'noWrap').length === 0,
    mhRowGrows: spacing ? spacing.getAttributeNS(ns, 'lineRule') : null,
    notes: (rows[62].textContent || '').replace(/\s+/g, ' ').trim(),
  };
});

exports.name = 'the mental health run is a spot on the form\'s own line, not a run with an inmate';

exports.run = async (base, t) => {
  // ---- two deputies on it, and a real run in the block above ----------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Mental Health Run', min: 2 }, { name: 'Transport', min: 1 }],
      deputies: [
        { name: 'SMITH', group: 'M/T', post: 'Mental Health Run', certified: true },
        { name: 'JONES', group: 'M/T', post: 'Mental Health Run', certified: true },
        { name: 'ORLOWE', group: 'M/T', post: 'Transport', certified: true },
      ],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    await page.waitForTimeout(200);
    const out = await sheet(page);

    t.softEq(out.mhLabels.join(' / '), 'Tuesday and Thursday / Mental Health Run',
      'the form keeps its own printed labels on that line');
    t.softEq(out.mhDeputies, '1. SMITH / 2. JONES',
      'and both deputies go in the box beside them, numbered, with no inmate and no destination');

    /* The box is about an inch and a quarter wide. Without both of these a second name is cut off
       on paper while the app still reports it printed -- the same trap as a packed post box. */
    t.soft(out.mhMayWrap, 'the box may wrap, because two names do not fit across it');
    t.softEq(out.mhRowGrows, 'auto',
      'and the row sizes itself, which is what makes the wrapping show');

    t.softEq(out.runRows.join(' ;; '), '||||Transport|ORLOWE',
      'the five numbered rows above are left for actual runs -- the mental health run no longer '
      + 'spends one of them repeating a heading the form prints two lines down',
      JSON.stringify(out.runRows));

    t.soft(/\(3\) OUTSIDE RUNS/.test(out.notes),
      'everyone on the block is counted, the mental health run included -- they are out of the '
      + 'building whichever line they print on', out.notes);

    // Placing somebody on it must not stop to ask who the inmate is.
    const asks = await page.evaluate(() => ({
      mentalHealth: isTransportPost(state.posts.find((p) => p.name === 'Mental Health Run')),
      transport: isTransportPost(state.posts.find((p) => p.name === 'Transport')),
    }));
    t.soft(!asks.mentalHealth,
      'placing a deputy on it asks nothing about an inmate or a destination, because on a day of '
      + 'several runs there is no answer -- and a question with no answer is how a spot ends up '
      + 'filled in by hand');
    t.soft(asks.transport,
      'while an ordinary transport post still asks, since that one is a single journey');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- one deputy, and none ---------------------------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Mental Health Transport', min: 1 }],
      deputies: [{ name: 'SMITH', group: 'M/T', post: 'Mental Health Transport' }],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    await page.waitForTimeout(150);
    const one = await sheet(page);
    t.softEq(one.mhDeputies, '1. SMITH',
      'one deputy is numbered the same way as anywhere else on the sheet');
    t.softEq(one.mhRowGrows, 'exact',
      'and one name leaves the row pinned to the one-page height, as the form drew it');

    // Take them off: the line goes back to being the form's, with nothing added to it.
    const none = await page.evaluate(async (d) => {
      const dep = state.deputies.find((x) => x.name === 'SMITH');
      dayRecord(d, true).moves[dep.id] = 'OFF';
      renderAll();
      const doc = new DOMParser().parseFromString(new TextDecoder().decode(
        (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
        'application/xml');
      const cells = Array.from(wordTableRows(doc)[54].children)
        .filter((n) => n.localName === 'tc');
      return {
        deputies: (cells[5].textContent || '').trim(),
        labels: [3, 4].map((c) => (cells[c].textContent || '').trim()).join(' / '),
      };
    }, DAY);
    t.softEq(none.deputies, '', 'with nobody on it the box is empty');
    t.softEq(none.labels, 'Tuesday and Thursday / Mental Health Run',
      'and the form still prints the line, because the line is the form\'s and not ours');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- which names find this line, and which must not ------------------------------------------
  // The post is recognised by its name, so the name is the one thing nobody should have to guess.
  // "Mental Health Runs" used to miss because the test wanted the singular -- the worst way for
  // this to fail, because the post looks right on Today and quietly prints somewhere else.
  //
  // The half that matters more is the half that must NOT match. The form has HOUSING units called
  // "Male Acute Mental Health (E5)" and "Non-Acute Mental Health (F6)". Anything that took those
  // for the run would empty a housing box near the top of the sheet and print its deputies at the
  // bottom, under a heading about transport.
  await withApp(base, { init: seed({ posts: [], deputies: [] }) }, async (page, pageErrors) => {
    const got = await page.evaluate(() => {
      const check = (list) => list.filter((n) => isMentalHealthRunPost({ name: n }));
      const theSpot = ['Mental Health Run', 'Mental Health Runs', 'mental health runs',
        'MENTAL HEALTH RUN', 'MH Run', 'MH Runs', 'MH Transport', 'Mental-Health Run',
        'Mental Health Transport', 'Mental Health Transports', 'Tues/Thurs MH Run',
        'Mental Health Run (Tues and Thurs)'];
      const notTheSpot = ['Male Acute Mental Health (E5)', 'Non-Acute Mental Health (F6)',
        'Mental Health', 'Transport', 'Medical Clinic', '(Tues and Fri) Medical Escort',
        'Male Programming (F4)', 'Hospital Watch'];
      return { missed: theSpot.filter((n) => !isMentalHealthRunPost({ name: n })),
               stolen: check(notTheSpot) };
    });

    t.softEq(got.missed.join('; '), '',
      'every reasonable way of naming the post finds the line -- singular, plural, MH, hyphenated',
      JSON.stringify(got.missed));
    t.softEq(got.stolen.join('; '), '',
      'and the two housing units that have "Mental Health" in their own names are left where they '
      + 'belong, which is the reason the name has to say run or transport as well',
      JSON.stringify(got.stolen));

    /* One rule, asked once. It used to be written out again inside skipLabelFillPost, so a name
       the two copies disagreed about would be kept off this line AND filled into an ordinary post
       box up the sheet -- printed twice, in the wrong place both times. */
    const agree = await page.evaluate(() => {
      const names = ['Mental Health Runs', 'MH Transport', 'Male Acute Mental Health (E5)'];
      return names.filter((n) => isMentalHealthRunPost({ name: n })
        !== skipLabelFillPost({ name: n, id: 'x' }));
    });
    t.softEq(agree.join('; '), '',
      'and the rest of the sheet asks the same question and gets the same answer',
      JSON.stringify(agree));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
