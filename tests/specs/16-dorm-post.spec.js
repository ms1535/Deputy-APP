'use strict';
// A general-population dorm: four to eight beds in a cell, and the unit comes out together.
//
// The thing that makes this a setting rather than a second app is that every man is assigned
// a physical bed. "13A" is cell 13 bed A, which is exactly as unique as E5's "1A" -- so every
// per-slot key in the app still identifies one person and nothing had to be re-keyed.
//
// What genuinely changes is three things, and this spec is those three:
//   the wording (a bed is not a cell),
//   rec (one dayroom event with a list of exceptions, not forty send-outs),
//   and a search covering a room full of men rather than one man's property.
//
// The fourth requirement is the one with no test: E5 must not move. Every other spec in this
// suite runs in the default profile and is that test.

const { withApp } = require('../lib');

const DORM = `localStorage.setItem('jail_post_profile','dorm'); localStorage.setItem('jail_inventory_done','skip');`;

const seed = (page) => page.evaluate(() => {
  appConfirm = async () => true;
  appAlert = async () => {};
  document.getElementById('postInput').value = 'B4';
  currentRoster = [
    { id: '1', cell: '13A', name: 'SMITH, JOHN', tags: [] },
    { id: '2', cell: '13B', name: 'JUNO, CARL', tags: [] },
    { id: '3', cell: '13C', name: 'REYES, VICTOR', tags: [] },
    { id: '4', cell: '14A', name: 'OKAFOR, OMAR', tags: [] },
    { id: '5', cell: '14B', name: 'HALE, TERRY', tags: [] },
  ];
  saveRosterData(); filterRoster(); renderRecTracker();
});

const dayroomText = (page) => page.evaluate(() =>
  document.getElementById('dayroomBox').textContent.replace(/\s+/g, ' ').trim());
const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));

exports.name = 'a dorm post: beds in a cell, and the unit out together';

exports.run = async (base, t) => {
  // ---- The id already says cell and bed --------------------------------------------------
  await withApp(base, { init: DORM }, async (page) => {
    const read = await page.evaluate(() => ({
      lettered: splitCellId('13A'),
      hyphenated: splitCellId('13-B'),
      numbered: splitCellId('13-2'),        // some units number beds instead
      plainCell: splitCellId('132'),
      roundTrip: normalizeCellId('13-02'),
      cellOfBed: cellOf('13A'),
      label: slotLabel('13A'),
      sentence: slotSentence('13A'),
    }));
    t.soft(read.lettered.pod === '13' && read.lettered.letter === 'A', 'cell 13 bed A', JSON.stringify(read.lettered));
    t.soft(read.hyphenated.pod === '13' && read.hyphenated.letter === 'B', 'written with a hyphen, same thing');
    t.soft(read.numbered.pod === '13' && read.numbered.letter === '2', 'a numbered bed reads too', JSON.stringify(read.numbered));
    t.soft(read.plainCell.letter === '', 'and cell 132 is not read as cell 13 bed 2', JSON.stringify(read.plainCell));
    t.soft(read.roundTrip === '13-2', 'a numbered bed keeps its hyphen or it becomes cell 132', read.roundTrip);
    t.soft(read.cellOfBed === '13', 'the room a bed is in');
    t.soft(read.label === '13·A' && /cell 13, bed A/.test(read.sentence), 'and how it reads to a person',
      read.label + ' / ' + read.sentence);
  });

  // On a single-cell post none of that vocabulary applies -- a cell IS the man.
  await withApp(base, {}, async (page) => {
    const read = await page.evaluate(() => ({ cellOf: cellOf('1A'), label: slotLabel('1A'), sentence: slotSentence('1A') }));
    t.soft(read.cellOf === '1A', 'on E5 the room and the slot are the same thing', read.cellOf);
    t.soft(read.label === '1A', 'and the row still reads 1A', read.label);
    t.soft(read.sentence === 'cell 1A', 'and so does the sentence', read.sentence);
  });

  // ---- The dayroom ------------------------------------------------------------------------
  await withApp(base, { init: DORM }, async (page, pageErrors) => {
    await seed(page);
    await page.evaluate(() => toggleAccordion('recContent', 'recArrow'));
    await page.waitForTimeout(200);
    t.soft(await page.evaluate(() => document.getElementById('dayroomGroup').getBoundingClientRect().height > 0),
      'the dayroom is on screen for a dorm post');

    // Two men who are not coming out, for two different reasons the app already knows.
    await page.evaluate(() => {
      lockdowns['13B'] = { name: 'JUNO, CARL', reason: 'Fighting in the dayroom', sinceMs: Date.now() };
      saveLockdowns();
      recLoss['14A'] = { name: 'OKAFOR, OMAR', days: 10, startMs: Date.now(), charge: 'Assault' };
      saveRecLoss();
      renderDayroom();
    });
    let v = await dayroomText(page);
    t.soft(/3 would come out/.test(v), 'it knows who would come out', v);
    t.soft(/2 staying in/.test(v), 'and how many are not', v);
    t.soft(/JUNO, CARL/.test(v) && /OKAFOR, OMAR/.test(v), 'naming them, not counting them', v);
    t.soft(/Locked down -- Fighting in the dayroom/.test(v) && /Disciplinary Segregation -- Assault/.test(v),
      'each with the reason the app already had -- nobody types it twice', v);

    await page.evaluate(() => openDayroom());
    await page.waitForTimeout(200);
    v = await dayroomText(page);
    t.soft(/Dayroom open since \d{4}/.test(v), 'opening it starts one clock for the unit', v);
    t.soft(/3 out · 2 in cell/.test(v), 'and the split is on the row', v);
    const opened = (await events(page)).join('|');
    t.soft(/DAYROOM OPENED -- 3 out, 2 in cell/.test(opened), 'the log says so', opened.split('|').pop());
    t.soft(/13B JUNO, CARL: Locked down -- Fighting in the dayroom/.test(opened),
      'with the real reason, not the wording the rec sheet has to use',
      opened.split('|').pop());

    // Securing writes the rec sheet: one line per man, both ends of the time at once.
    await page.evaluate(() => secureDayroom());
    await page.waitForTimeout(200);
    const sheet = await page.evaluate(() => Object.entries(recRoundLog).map(([slot, e]) =>
      ({ slot, name: e.name, reason: e.reason, out: e.timeOut, in: e.timeIn })));
    t.eq(sheet.length, 5, 'every man on the unit is on the rec sheet');
    const out = sheet.filter((r) => !r.reason);
    t.eq(out.length, 3, 'three of them went out');
    t.soft(out.every((r) => /^\d{4}$/.test(r.out) && /^\d{4}$/.test(r.in)),
      'with a time out and a time in', JSON.stringify(out));
    const carl = sheet.find((r) => r.slot === '13B');
    t.soft(carl && carl.reason === 'Voluntarily Locked Down Early' && carl.out === 'X',
      'and the locked-down man is on it with his reason', JSON.stringify(carl));
    const omar = sheet.find((r) => r.slot === '14A');
    t.soft(omar && omar.reason === 'Inmate in Disciplinary Segregation',
      'as is the man serving loss of rec', JSON.stringify(omar));
    t.soft(/DAYROOM SECURED/.test((await events(page)).join('|')), 'and the log closes it out');

    // A man sent out on his own earlier keeps his own times -- his are the true ones.
    await page.evaluate(() => {
      recRoundLog = {}; saveRecRoundLog();
      sendToRec('13A', 'SMITH, JOHN');
      recRoundLog['13A'].timeOut = '0801';
      openDayroom();
    });
    await page.evaluate(() => secureDayroom());
    await page.waitForTimeout(200);
    t.soft(await page.evaluate(() => recRoundLog['13A'].timeOut === '0801'),
      'the dayroom does not overwrite a rec time already recorded');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The dayroom does not exist on a single-cell post.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(() => toggleAccordion('recContent', 'recArrow'));
    await page.waitForTimeout(200);
    t.soft(await page.evaluate(() => document.getElementById('dayroomGroup').getBoundingClientRect().height === 0),
      'no dayroom on a post where rec is sent out a cell at a time');
  });

  // ---- A search covers the room ------------------------------------------------------------
  await withApp(base, { init: DORM }, async (page, pageErrors) => {
    await seed(page);
    await page.evaluate(() => { generateSearches(); });
    await page.waitForTimeout(200);
    const targets = await page.evaluate(() => dailySearchTargets.map((s) => s.cell));
    t.soft(targets.every((c) => /^\d+$/.test(c)), 'the draw is over cells, not beds', JSON.stringify(targets));
    t.soft(new Set(targets).size === targets.length, 'and never the same cell twice in one draw', JSON.stringify(targets));

    // Doing cell 13 by hand has to take 13 out of the draw -- otherwise it comes up tomorrow.
    // By hand means the Cell Search checklist, which is what replaced Ad-Hoc Search.
    await page.evaluate(async () => {
      appAlert = async () => {};
      appConfirm = async () => false;
      getBlankCellSearchPdf = async () => new Uint8Array(1);
      ensurePdfLib = () => true;
      window.PDFLib = { PDFDocument: { load: async () => ({
        getForm: () => ({
          getTextField: () => ({ setText() {} }),
          getCheckBox: () => ({ check() {}, uncheck() {} }),
          getFields: () => [],
        }),
        embedPng: async () => ({ width: 1, height: 1 }),
        getPage: () => ({ drawImage() {} }),
        save: async () => new Uint8Array(1),
      }) } };
      saveFormFile = async (b, f) => ({ where: 'the unit folder', note: '', name: f });
      await openCellSearch('13B');
      document.getElementById('csLocation').value = '13B';   // the bed, as it would be typed
      await submitCellSearch();
    });
    await page.waitForTimeout(200);
    const hist = await page.evaluate(() => searchHistory.map((h) => h.cell));
    t.soft(hist.indexOf('13') !== -1, 'a search entered against a bed is remembered against the cell',
      JSON.stringify(hist));
    t.soft(hist.indexOf('13B') === -1, 'not against the bed, which nobody searches on its own',
      JSON.stringify(hist));
    // The log line carries the location as it was written on the form -- the SHR-CC-41 says 13B,
    // so the shift log saying 13B is the two agreeing. The bed-to-cell collapse is the ten-day
    // memory's job, checked above, and that is the only place it changes anything.
    t.soft(/RANDOM SHAKEDOWN CONDUCTED: cell |CELL SEARCH CONDUCTED: 13B\b/.test((await events(page)).join('|')),
      'and the log line matches what went on the form', (await events(page)).slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The board -----------------------------------------------------------------------------
  // Not their real floorboard -- nobody has handed one over yet -- but a board that prints,
  // counts, and says out loud that it is a stand-in.
  await withApp(base, { init: DORM }, async (page, pageErrors) => {
    await seed(page);
    const blocks = await page.evaluate(() => dormFloorboardBlocks());
    t.eq(blocks.length, 1, 'five men in two cells is one row of the board');
    t.soft(blocks[0].pods.length === 2, 'a column per cell', JSON.stringify(blocks[0].pods.map((p) => p.label)));
    t.soft(blocks[0].pods[0].label === 'CELL 13' && blocks[0].pods[0].letters.join('') === 'ABC',
      'with its beds under it', JSON.stringify(blocks[0].pods[0]));
    t.soft(blocks[0].totalRow > blocks[0].entryStartRow, 'and room for the deepest cell in the row');

    const saved = await page.evaluate(async () => {
      window.__wb = null;
      saveSheetFile = async (b) => { window.__wb = b; return { where: 'test', note: '' }; };
      await exportFloorboardXLSX();
      return !!(window.__wb && window.__wb.length > 1000);
    });
    t.soft(saved, 'and the whole thing exports without the E5 pod numbers it does not have');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });
};
