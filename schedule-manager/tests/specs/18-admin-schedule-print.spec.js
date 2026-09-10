'use strict';
// Admin requires its established Word form exactly as issued. Schedule Manager may fill the
// blanks, but it must not redraw or restyle that form. The embedded DOCX remains the source and
// every package part except word/document.xml must pass through byte-for-byte.

const { withApp, seed } = require('../lib');

exports.name = 'the exact administrative Word template is filled from the current schedule';
const DAY = '2026-08-12';

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      shifts: ['A-Co', 'B-Co', 'C-Co'],
      posts: [
        { name: 'JK-B1', min: 1 },
        { name: 'JK-B2', min: 1 },
        { name: 'Master Control', min: 1 },
        { name: 'Hospital Watch', min: 1 },
        { name: 'Transport', min: 1 },
      ],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'JK-B1' },
        { name: 'BRAVO', group: 'M/T', post: 'JK-B2' },
        { name: 'CONTROL', group: 'M/T', post: 'Master Control' },
        { name: 'WATCH', group: 'M/T', post: 'Hospital Watch', certified: true },
        { name: 'RUNNER', group: 'M/T', post: 'Transport', certified: true },
        { name: 'LEAVE', group: 'M/T', post: 'JK-B1' },
        { name: 'CALLED OFF', group: 'M/T', post: 'JK-B2' },
        { name: 'SGT ADMIN', group: 'M/T', supervisor: true },
        { name: 'SGT RECEPTION', group: 'M/T', supervisor: true },
        { name: 'SGT FIRST', group: 'M/T', supervisor: true },
        { name: 'SGT CG', group: 'M/T', supervisor: true },
        { name: 'SGT SECOND', group: 'M/T', supervisor: true },
        { name: 'OVERTIME ONE', group: 'M/T', post: 'JK-B2', shift: 1 },
        { name: 'OVERTIME TWO', group: 'M/T', post: 'JK-B2', shift: 2 },
      ],
      leave: [{ name: 'LEAVE', type: 'VA8', start: DAY }],
      days: { [DAY]: { moves: { 'CALLED OFF': 'OFF' } } },
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => {
      current.date = d;
      const watch = state.deputies.find((item) => item.name === 'WATCH');
      const record = dayRecord(d, true);
      state.supervisorSpots = [
        { id: 'admin', name: 'Admin', order: 1 },
        { id: 'reception', name: 'Reception', order: 2 },
        { id: 'first', name: '1st floor Supervisor', order: 3 },
        { id: 'cg', name: 'C and G Units', order: 4 },
        { id: 'second', name: '2nd floor Supervisor', order: 5 },
      ];
      // Supervisor spots are keyed by shift as well as spot now, so two companies can put
      // different sergeants in the same area on the same day.
      current.shiftId = state.shifts[0].id;
      const spot = (id, name) => {
        record.supervisorAssignments[supervisorAssignmentKey(current.shiftId, id)] =
          state.deputies.find((x) => x.name === name).id;
      };
      spot('admin', 'SGT ADMIN');
      spot('reception', 'SGT RECEPTION');
      spot('first', 'SGT FIRST');
      spot('cg', 'SGT CG');
      spot('second', 'SGT SECOND');
      record.hospitalWatches = { [watch.id]: { hospital: 'Grant Medical Center', inmateName: 'DOE, JOHN', soNumber: '123456' } };
      const otPost = state.posts.find((item) => item.name === 'JK-B2');
      state.otLog.push(
        { id: 'ot_one', date: d, shiftId: state.shifts[0].id,
          deputyId: state.deputies.find((x) => x.name === 'OVERTIME ONE').id,
          postId: otPost.id, result: 'accepted', hours: '7-11', at: d + 'T07:00:00Z' },
        { id: 'ot_two', date: d, shiftId: state.shifts[0].id,
          deputyId: state.deputies.find((x) => x.name === 'OVERTIME TWO').id,
          postId: otPost.id, result: 'accepted', hours: '11-3', at: d + 'T11:00:00Z' });
      current.shiftId = state.shifts[0].id;
      const closed = state.posts.find((p) => p.name === 'JK-B1');
      closed.closed = true;
      showTab('today');
    }, DAY);
    await page.waitForTimeout(150);

    const result = await page.evaluate(async () => {
      /* The print chooser, measured from the dialog a supervisor actually sees. Opened once and
         read, rather than counted out of the source of the function that builds it -- that count
         broke the moment the three choices came from a shared helper, which changed nothing at
         all about the dialog. */
      const openChooser = async () => {
        choosePrint();
        await new Promise((r) => setTimeout(r, 60));
        const out = {
          options: document.querySelectorAll('#modalActions .print-option').length,
          labels: Array.from(document.querySelectorAll('#modalActions button'))
            .map((b) => b.textContent),
        };
        closeModal(null);
        await new Promise((r) => setTimeout(r, 20));
        return out;
      };
      const chooserDialog = await openChooser();

      const before = await unzipBytes(base64Bytes(ADMIN_TEMPLATE_B64).buffer);
      const built = await buildAdminTemplateBytes();
      const after = await unzipBytes(built.buffer);
      const unchanged = Object.keys(before).filter((name) => name !== 'word/document.xml')
        .every((name) => {
          const a = before[name], b = after[name];
          return b && a.length === b.length && a.every((byte, i) => byte === b[i]);
        });
      const xml = new TextDecoder().decode(after['word/document.xml']);
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const text = doc.documentElement.textContent;
      const rows = wordTableRows(doc);
      return {
        signature: String.fromCharCode(built[0], built[1]),
        sameParts: unchanged && Object.keys(before).length === Object.keys(after).length,
        rowCount: rows.length,
        fittedCells: doc.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'tcFitText').length,
        noWrapCells: doc.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'noWrap').length,
        fixedLayouts: Array.from(doc.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'tblLayout'))
          .filter((node) => node.getAttributeNS(
            'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'type') === 'fixed').length,
        // Runs that carry text. The issued form has dozens of empty runs in its blank cells and
        // they arrive with no <w:sz> of their own -- nothing to clip, and giving them one would
        // be restyling the form this spec elsewhere requires to pass through untouched.
        oversizedDetailRuns: rows.slice(3).flatMap((row) => Array.from(row.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'r')))
          .filter((run) => (run.textContent || '').trim())
          .filter((run) => {
            const size = run.getElementsByTagNameNS(
              'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'sz')[0];
            return !size || Number(size.getAttributeNS(
              'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'val')) > 14;
          }).length,
        compactParagraphs: Array.from(doc.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'spacing'))
          .filter((node) => node.getAttributeNS(
            'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'lineRule') === 'exact'
            && node.getAttributeNS(
              'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'line') === '160').length,
        printOptionCount: chooserDialog.options,
        printOptionCss: Array.from(document.styleSheets).some((sheet) =>
          Array.from(sheet.cssRules || []).some((rule) => rule.selectorText === '#modalActions.print-options')),
        text,
        hospitalPrompt: askHospitalWatchDetails.toString(),
        chooser: chooserDialog.labels.indexOf('Exact admin template (Word)') >= 0,
        printInNav: !!document.querySelector('#tabs #btnPrintSchedule'),
        printInTodayPane: !!document.querySelector('#pane-today button[onclick="choosePrint()"]'),
        shiftNames: state.shifts.map((item) => item.name),
        halves: overtimeHalfLabels(current.shiftId),
      };
    });

    t.soft(result.signature === 'PK', 'the result is a real Word ZIP package', result.signature);
    t.soft(result.sameParts,
      'every template package part except the filled document text is byte-for-byte unchanged');
    t.soft(result.rowCount === 67, 'the original 67-row form is still the form', String(result.rowCount));
    t.soft(result.fittedCells === 0 && result.noWrapCells > 40,
      'filled cells stay on one line without Word spreading letters across the cell',
      result.fittedCells + ' fitted / ' + result.noWrapCells + ' no-wrap');
    t.soft(result.fixedLayouts === 1,
      'the issued table keeps its fixed column widths so populated rows remain on one page');
    t.soft(result.compactParagraphs > 100,
      'the table uses exact compact line spacing so its final rows remain on page one');
    t.soft(result.oversizedDetailRuns === 0,
      'detail text is sized below the exact line height so capitals and descenders are not clipped');
    t.soft(/SGT ADMIN[\s\S]*SGT RECEPTION[\s\S]*SGT FIRST[\s\S]*SGT CG[\s\S]*SGT SECOND/.test(result.text),
      'all five supervisor positions populate the administrative form');
    /* Counted off the dialog the supervisor actually sees rather than off the source of the
       function that builds it. The source count broke as soon as the three choices were built by
       a shared helper, which changed nothing about the dialog. */
    t.soft(result.printOptionCount === 3 && result.printOptionCss,
      'all three print choices are rendered with the same one-row option style',
      String(result.printOptionCount));
    // The SO number carries its label on the form now -- "DOE, JOHN / SO# 123456".
    t.soft(/DOE, JOHN \/ SO# 123456[\s\S]*Grant Medical Center[\s\S]*WATCH/.test(result.text),
      'hospital, inmate, SO number, and deputy fill the Hospital Watches section');
    t.soft(result.hospitalPrompt.includes('watchHospital')
      && result.hospitalPrompt.includes('watchInmate') && result.hospitalPrompt.includes('watchSo'),
      'assigning a hospital watch asks for hospital, inmate name, and SO number');
    t.soft(result.chooser, 'the exact Word template is selectable from the print chooser');
    t.soft(result.printInNav && !result.printInTodayPane,
      'the print schedule action is in the main navigation instead of the bottom of Today');
    t.soft(/OVERTIME ONE \(OT\) \(7-11\)/.test(result.text)
      && /OVERTIME TWO \(OT\) \(11-3\)/.test(result.text),
      'overtime names carry OT and their working hours on the schedule and in the right-hand box');
    // The blocks are labelled in military time now, and each shift can be given its own hours,
    // so this asks the app what the labels are rather than pinning one spelling of them.
    t.soft(new RegExp('OT \\(1\\) ' + result.halves[0] + ' - \\(1\\) ' + result.halves[1])
      .test(result.text),
      'Roll Call Notes counts overtime separately for each time block',
      result.halves.join(' / '));
    t.soft(result.shiftNames.join('|') === 'A Company|B Company|C Company',
      'the three standard shifts use the Company names from the template',
      result.shiftNames.join(' | '));
    t.soft(/Female Orientation \(B1\)[\s\S]*1 XXXXXXXX[\s\S]*2 XXXXXXXX/.test(result.text),
      'every staffing box for a closed housing unit is crossed out');
    t.soft(/Male Inmate Workers \(B2\)[\s\S]*1 BRAVO/.test(result.text),
      'B2 is filled in its existing template cell');
    t.soft(/Control Center[\s\S]*1 CONTROL/.test(result.text),
      'Control Center is filled in its existing template cell');
    t.soft(/Hospital Watches[\s\S]*WATCH/.test(result.text),
      'hospital watches are filled in the original section');
    t.soft(/Outside Runs[\s\S]*Transport[\s\S]*RUNNER/.test(result.text),
      'outside runs are filled in the original section');
    t.soft(/Approved Leave[\s\S]*LEAVE[\s\S]*VA8/.test(result.text),
      'approved leave is filled in the original section');
    t.soft(/Mark Offs[\s\S]*CALLED OFF/.test(result.text),
      'mark offs are filled in the original section');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- a post's names go in that post's own box --------------------------------------------------
  // F3 takes two deputies. The sheet used to write "1 SMITH" beside the F3 label and push
  // "2 JONES" onto the next row down -- where the label column is blank, so the sheet read as a
  // second post with no name. It also spent one row per deputy, and rows are exactly what runs
  // out as more posts are opened on the form.
  //
  // Both names now go in F3's own box, numbered, and the row below stays free.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Male Behavior Mgmt. 2 (F3)', min: 2 }],
      deputies: [
        { name: 'SMITH', group: 'M/T', post: 'Male Behavior Mgmt. 2 (F3)' },
        { name: 'JONES', group: 'M/T', post: 'Male Behavior Mgmt. 2 (F3)' },
      ],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const out = await page.evaluate(async () => {
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const built = await buildAdminTemplateBytes();
      const parts = await unzipBytes(built.buffer);
      const doc = new DOMParser().parseFromString(
        new TextDecoder().decode(parts['word/document.xml']), 'application/xml');
      const rows = wordTableRows(doc);
      let at = -1;
      rows.forEach((r, i) => {
        const text = Array.from(r.children).filter((n) => n.localName === 'tc')
          .map((c) => (c.textContent || '').trim());
        if (text.some((t) => t.indexOf('SMITH') >= 0)) at = i;
      });
      const cellsOf = (i) => Array.from((rows[i] || { children: [] }).children)
        .filter((n) => n.localName === 'tc');
      const textOf = (i) => cellsOf(i).map((c) => (c.textContent || '').trim());
      const spacing = at >= 0 ? rows[at].getElementsByTagNameNS(W, 'spacing')[0] : null;
      return {
        row: textOf(at),
        nextRow: textOf(at + 1),
        lineRule: spacing ? spacing.getAttributeNS(W, 'lineRule') : null,
        noWrapCells: at >= 0
          ? cellsOf(at).filter((c) => c.getElementsByTagNameNS(W, 'noWrap').length).length : -1,
      };
    });

    const box = out.row.find((c) => c.indexOf('SMITH') >= 0) || '';
    t.softEq(box, '1. SMITH / 2. JONES',
      'both deputies are in the post\'s own box, numbered', JSON.stringify(out.row));
    t.soft(out.row.some((c) => /F3/.test(c)),
      'beside the label they belong to', JSON.stringify(out.row));
    t.soft(!out.nextRow.some((c) => c.indexOf('JONES') >= 0),
      'and the row below is left free rather than carrying a nameless second post',
      JSON.stringify(out.nextRow));

    /* The body rows are pinned to an exact line height so the sheet fits one page, which clips a
       wrapped line rather than showing it. A packed box has to be allowed to wrap AND the row
       allowed to grow, or the second name is simply cut off on paper -- invisibly, because the
       app would still say it printed. */
    t.softEq(out.lineRule, 'auto',
      'the packed row sizes itself, so a long pair is not clipped', String(out.lineRule));
    t.softEq(out.noWrapCells, 0,
      'and the cell may wrap, which is what makes the extra height do anything',
      String(out.noWrapCells));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- one deputy is left exactly as it was ------------------------------------------------------
  // The common box on the sheet must not change appearance because of a feature for the rare one.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Male Detox (E4)', min: 1 }],
      deputies: [{ name: 'DETOX', group: 'M/T', post: 'Male Detox (E4)' }],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const out = await page.evaluate(async () => {
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const built = await buildAdminTemplateBytes();
      const parts = await unzipBytes(built.buffer);
      const doc = new DOMParser().parseFromString(
        new TextDecoder().decode(parts['word/document.xml']), 'application/xml');
      const rows = wordTableRows(doc);
      let at = -1;
      rows.forEach((r, i) => {
        const text = Array.from(r.children).filter((n) => n.localName === 'tc')
          .map((c) => (c.textContent || '').trim());
        if (text.some((t) => t.indexOf('DETOX') >= 0)) at = i;
      });
      const sp = at >= 0 ? rows[at].getElementsByTagNameNS(W, 'spacing')[0] : null;
      return {
        cell: Array.from(rows[at].children).filter((n) => n.localName === 'tc')
          .map((c) => (c.textContent || '').trim()).find((c) => c.indexOf('DETOX') >= 0),
        lineRule: sp ? sp.getAttributeNS(W, 'lineRule') : null,
        line: sp ? sp.getAttributeNS(W, 'line') : null,
      };
    });
    t.softEq(out.cell, '1 DETOX', 'a single name prints exactly as it always did');
    t.softEq(out.lineRule + ' ' + out.line, 'exact 192',
      'on a row still pinned to the one-page line height');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a number on the sheet means a deputy ------------------------------------------------------
  // The issued form carries a stationary 1, 2, 3 down each post's lines. Packing puts all of a
  // post's names on line one, so the numbers below it were left standing with nothing beside them.
  // On paper that does not read as an empty line -- it reads as a deputy whose name failed to
  // print, which is the report that came back from the first supervisor to try it.
  //
  // So when the app writes names into a box, it owns the whole box: one name, one number.
  //
  // The case that is deliberately NOT touched is the post with nobody on it. Its 1, 2, 3 are the
  // blank lines a supervisor writes on, and every box the app does not fill still shows them.
  // Stripping them from only the empty boxes the app happens to know about would make two
  // identical-looking empty boxes print differently for no reason anybody could see.
  await withApp(base, {
    init: seed({
      posts: [
        // Six lines on the form, one deputy. Five stationary numbers to answer for.
        { name: 'Control Center', min: 1 },
        // Three lines, nobody on it. Left as the form draws it.
        { name: 'Male Orientation 1 (B3)', min: 3 },
      ],
      deputies: [{ name: 'DETOX', group: 'M/T', post: 'Control Center', certified: true }],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const out = await page.evaluate(async () => {
      const built = await buildAdminTemplateBytes();
      const parts = await unzipBytes(built.buffer);
      const doc = new DOMParser().parseFromString(
        new TextDecoder().decode(parts['word/document.xml']), 'application/xml');
      const rows = wordTableRows(doc);
      const cells = (i) => Array.from((rows[i] || { children: [] }).children)
        .filter((n) => n.localName === 'tc').map((c) => (c.textContent || '').trim());
      // Where each label sits, and the blanks the form gives it underneath.
      const find = (label) => {
        for (let i = 0; i < rows.length; i++) {
          const at = cells(i).indexOf(label);
          if (at >= 0) return { row: i, col: at };
        }
        return null;
      };
      const filled = find('Control Center');
      const empty = find('Male Orientation 1 (B3)');
      const below = (spot, n) => {
        const out = [];
        for (let i = 1; i <= n; i++) out.push(cells(spot.row + i)[spot.col + 1]);
        return out;
      };
      return {
        filledLine1: filled ? cells(filled.row)[filled.col + 1] : null,
        filledBelow: filled ? below(filled, 4) : null,
        emptyLine1: empty ? cells(empty.row)[empty.col + 1] : null,
        emptyBelow: empty ? below(empty, 2) : null,
      };
    });

    t.softEq(out.filledLine1, '1 DETOX', 'the one deputy on the post is numbered 1');
    t.softEq((out.filledBelow || []).join('|'), '|||',
      'and the form\'s own 2, 3, 4, 5 underneath are cleared -- a bare number reads as a deputy '
      + 'who failed to print', JSON.stringify(out.filledBelow));

    t.softEq(out.emptyLine1, '1',
      'a post with nobody on it keeps its first blank line', JSON.stringify(out.emptyLine1));
    t.softEq((out.emptyBelow || []).join('|'), '2|3',
      'and the rest of them, because those are the lines a supervisor writes on and every '
      + 'unfilled box on the sheet still shows them', JSON.stringify(out.emptyBelow));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
