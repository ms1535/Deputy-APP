'use strict';
// B4's floorboard, matched to the workbook the unit actually keeps.
//
// Their sheet is not E5's. Thirteen cells, four to a row, at their row numbers; cell 01 is the
// ADA cell with three beds and the rest have four; and the name and the SO number share one
// box ("ARMENTROUT, M #0003428") where E5 keeps them in separate columns. So a board is now a
// layout plus how a name is written in it, chosen by the post's own name -- which is what
// makes the next unit an entry in a table rather than another app.
//
// The names here are invented. The real roster this was matched against is not in this repo
// and should not be.

const { withApp } = require('../lib');

// Shaped like the county's Pod Worksheet: cell, surname, first, middle initial, SO#, then the
// booking and custody columns. Including a two-word surname, which is the case that broke.
const POD_WORKSHEET = [
  'Cell: Last Name: First Name: MI: Booking #: SO #: Current Loc: Bin#: Custody Level:',
  '01-A ALPHA ANDREW W 0003428 20260519028 VFEL IN-CELL 0306 5-Medium Pre',
  '01-B BRAVO BRENDAN W 0039195 20260727047 FEL IN-CELL 0564 3-High Medium',
  '01-C CHARLIE MARCUS D 0192847 20260726011 FEL IN-CELL 0684 4-Medium',
  'Total: 3',
  '02-A DELTA ECHO ERIC L 0443608 20260410042 VFEL IN-CELL 0373 4-Medium',
  '02-B',
  '02-C FOXTROT CARLOS R 0027988 20260701099 MISD IN-CELL 0201 4-Medium',
  'Total: 2',
].join('\n');

const importPaste = async (page, text) => {
  await page.evaluate((t) => {
    appConfirm = async () => true;
    appAlert = async (m) => { window.__said = m; };
    document.getElementById('rosterPasteArea').value = t;
    return processPastedRoster();
  }, text);
  await page.waitForTimeout(300);
};

exports.name = 'B4: their own floorboard, and a surname with two words in it';

exports.run = async (base, t) => {
  // ---- The roster the unit prints ----------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_post_profile','dorm');` }, async (page, pageErrors) => {
    await importPaste(page, POD_WORKSHEET);
    const roster = await page.evaluate(() => currentRoster.map((r) => `${r.cell}|${r.name}|${r.id}`));

    t.soft(roster.length === 5, 'five men read off the worksheet', JSON.stringify(roster));
    t.soft(roster.indexOf('1A|ALPHA, ANDREW|0003428') !== -1, 'cell and bed, name, and SO number', JSON.stringify(roster));

    // The one that used to come through with no number at all: the SO# sits one token further
    // out when the surname is two words, and the old scan stopped short of it.
    const two = roster.find((r) => /DELTA ECHO/.test(r));
    t.soft(!!two, 'a two-word surname stays two words', JSON.stringify(roster));
    t.soft(two === '2A|DELTA ECHO, ERIC|0443608',
      'and keeps its SO number, which is what prints on the board', two);

    t.soft(await page.evaluate(() => offlineCells.some((c) => c.cell === '2B' && c.status === 'EMPTY')),
      'an empty bed goes to the availability tracker, not the roster');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The board -----------------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_post_profile','dorm');` }, async (page, pageErrors) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'B4'; });
    await importPaste(page, POD_WORKSHEET);

    const chosen = await page.evaluate(() => {
      const byPost = (p) => { document.getElementById('postInput').value = p; const l = floorboardLayout(); return { span: l.span, combined: !!l.combined, cf: !!l.cf, dorm: !!l.dormNote }; };
      return { b4: byPost('B4'), b4Spaced: byPost(' b4 '), e5: byPost('E5'), other: byPost('C7') };
    });
    t.soft(chosen.b4.span === 2 && chosen.b4.combined, 'B4 gets its own board -- two columns, one name box',
      JSON.stringify(chosen.b4));
    t.soft(JSON.stringify(chosen.b4Spaced) === JSON.stringify(chosen.b4),
      'however the post name is typed', JSON.stringify(chosen.b4Spaced));
    t.soft(chosen.e5.span === 3 && !chosen.e5.combined && chosen.e5.cf,
      'E5 still gets E5\'s, with its colour rules', JSON.stringify(chosen.e5));
    t.soft(chosen.other.dorm, 'and a unit nobody has handed a workbook over for gets one built from its roster',
      JSON.stringify(chosen.other));

    // Print it and read it back.
    const cells = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'B4';
      // A lockdown, to prove the keyword still reaches the printed page on a board with no
      // colour rules of its own.
      lockdowns['1C'] = { name: 'CHARLIE, MARCUS', reason: 'Fighting', sinceMs: Date.now() };
      window.__wb = null;
      saveSheetFile = async (b) => { window.__wb = b; return { where: 'test', note: '' }; };
      await exportFloorboardXLSX();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(window.__wb.buffer || window.__wb);
      const ws = wb.worksheets[0];
      const at = (a) => { const v = ws.getCell(a).value; return v && v.formula ? '=' + v.formula : v; };
      return {
        h1: at('A1'), h2: at('D1'), h8: at('A8'), h15: at('A15'), h22: at('A22'),
        a2: at('A2'), b2: at('B2'), b3: at('B3'), b4: at('B4'),
        e2: at('E2'), b5: at('B5'),
        total1: at('B6'), total2: at('E6'),
        doubleMat: at('H22'), runners: at('H23'), updated: at('E25'), stamp: at('H25'),
        htLabel: at('J26'), ht: at('K26'),
        widthB: ws.getColumn(2).width, widthA: ws.getColumn(1).width,
      };
    });

    t.soft(cells.h1 === '01  ADA (3-5)', 'cell 01 is the ADA cell, labelled as they label it', String(cells.h1));
    t.soft(cells.h2 === '02  (3-5)' && cells.h8 === '05  (3-5)' && cells.h15 === '09  (3-5)',
      'four cells to a row, at their row numbers', [cells.h2, cells.h8, cells.h15].join(' / '));
    t.soft(cells.h22 === '13  (Restriction)', 'and 13 on its own at the bottom', String(cells.h22));

    t.soft(cells.a2 === 'A', 'the bed letter leads the row');
    t.soft(cells.b2 === 'ALPHA, A #0003428', 'name and SO number in one box, their way', String(cells.b2));
    t.soft(cells.b4 === 'CHARLIE, M #0192847 (LOCKDOWN)',
      'and a lockdown still shows on a board with no colour rules', String(cells.b4));
    t.soft(cells.b5 == null, 'cell 01 stops at three beds -- there is no bed D in the ADA cell', String(cells.b5));
    t.soft(cells.e2 === 'DELTA ECHO, E #0443608', 'the two-word surname prints whole, with its number', String(cells.e2));

    t.soft(/^=COUNTIFS\(B2:B4/.test(String(cells.total1)), 'each cell counts its own beds', String(cells.total1));
    t.soft(/^=COUNTIFS\(E2:E5/.test(String(cells.total2)), 'over four rows where there are four beds', String(cells.total2));

    t.soft(cells.doubleMat === 'Double Mat' && cells.runners === 'Runners',
      'the two standing labels are on it', [cells.doubleMat, cells.runners].join(' / '));
    t.soft(cells.updated === 'UPDATED :', 'so is the updated stamp');
    t.soft(/^\d{1,2}\/\d{1,2}\/\d{4} (Aco|Bco|Cco)$/.test(String(cells.stamp)),
      'written the way they write it -- date and shift', String(cells.stamp));
    t.soft(cells.htLabel === 'Housing Total:' && /^=B6\+E6/.test(String(cells.ht)),
      'and the housing total adds the cells up rather than being typed in', String(cells.ht));

    t.soft(Math.abs(cells.widthB - 32.4) < 0.2 && Math.abs(cells.widthA - 4.3) < 0.2,
      'their column widths, so a printed copy sits where the eye expects it',
      `${cells.widthA} / ${cells.widthB}`);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });
};
