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
        /* Of the cells carrying a name the app wrote, how many are NOT held to one line.
           A packed box is allowed to wrap and is excluded -- it is the one cell that must.
           Counting raw noWrap elements instead used to pass on cells the app had merely
           emptied, so the number went up when the form was being restyled for nothing. */
        wrappableFilled: (() => {
          const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
          const written = /ALPHA|BRAVO|CONTROL|WATCH|RUNNER|OVERTIME/;
          const loose = [];
          rows.slice(5).forEach((row, i) => {
            Array.from(row.children).filter((n) => n.localName === 'tc').forEach((cell) => {
              const text = (cell.textContent || '').trim();
              if (!written.test(text) || text.indexOf(' / ') >= 0) return;
              if (!cell.getElementsByTagNameNS(W, 'noWrap').length) loose.push(text);
            });
          });
          return loose;
        })(),
        /* Cells the app only emptied must come back exactly as the form drew them. */
        blankNoWrap: (() => {
          const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
          let n = 0;
          rows.slice(5).forEach((row) => {
            Array.from(row.children).filter((x) => x.localName === 'tc').forEach((cell) => {
              if ((cell.textContent || '').trim()) return;
              if (cell.getElementsByTagNameNS(W, 'noWrap').length) n += 1;
            });
          });
          return n;
        })(),
        fixedLayouts: Array.from(doc.getElementsByTagNameNS(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'tblLayout'))
          .filter((node) => node.getAttributeNS(
            'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'type') === 'fixed').length,
        /* Names the app writes must be smaller than the line they sit on, or the row's exact
           height clips them and the app still reports it printed.

           This used to pin one magic number -- runs had to be 7pt or under -- which said nothing
           about the height it had to fit inside. When the form went from a 160-twip line to a
           192-twip one the names went to 8pt with it, still comfortably inside, and the check
           failed anyway. So compare the two: a run's size in twips against its own row's. */
        clippedNames: (() => {
          const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
          const written = /ALPHA|BRAVO|CONTROL|WATCH|RUNNER|LEAVE|CALLED OFF|OVERTIME/;
          const bad = [];
          rows.forEach((row, i) => {
            const spacing = row.getElementsByTagNameNS(W, 'spacing')[0];
            if (!spacing || spacing.getAttributeNS(W, 'lineRule') !== 'exact') return;
            const line = Number(spacing.getAttributeNS(W, 'line'));
            Array.from(row.getElementsByTagNameNS(W, 'r')).forEach((run) => {
              const text = (run.textContent || '').trim();
              if (!written.test(text)) return;
              const size = run.getElementsByTagNameNS(W, 'sz')[0];
              // <w:sz> is half-points; a point is 20 twips, so twips = val * 10.
              const twips = size ? Number(size.getAttributeNS(W, 'val')) * 10 : Infinity;
              if (twips > line) bad.push('row ' + i + ' "' + text + '" ' + twips + ' > ' + line);
            });
          });
          return bad;
        })(),
        /* How many paragraphs are pinned to an exact line height, and which heights are in use.
           The count is what keeps the sheet on one page; the value it is pinned to is the form's
           business and has already moved once (160 -> 192), so this no longer names one. */
        exactHeights: (() => {
          const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
          const tally = {};
          Array.from(doc.getElementsByTagNameNS(W, 'spacing'))
            .filter((node) => node.getAttributeNS(W, 'lineRule') === 'exact')
            .forEach((node) => {
              const line = node.getAttributeNS(W, 'line');
              tally[line] = (tally[line] || 0) + 1;
            });
          return tally;
        })(),
        printOptionCount: chooserDialog.options,
        printOptionCss: Array.from(document.styleSheets).some((sheet) =>
          Array.from(sheet.cssRules || []).some((rule) => rule.selectorText === '#modalActions.print-options')),
        text,
        hospitalPrompt: askHospitalWatchDetails.toString(),
        chooser: chooserDialog.labels.indexOf('Admin Schedule') >= 0,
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
    t.softEq(result.fittedCells, 0,
      'Word is never asked to fit text by spreading letters across the cell');
    t.softEq(result.wrappableFilled.join('; '), '',
      'and every cell carrying a single name is held to one line',
      JSON.stringify(result.wrappableFilled));
    /* The issued form has no noWrap anywhere. Anything the app merely empties must still have
       none: a property added to a cell we are deliberately leaving blank is the app restyling a
       form the rule says passes through untouched apart from what it fills. */
    t.softEq(result.blankNoWrap, 0,
      'a cell the app only emptied is left exactly as the form drew it',
      String(result.blankNoWrap));
    t.soft(result.fixedLayouts === 1,
      'the issued table keeps its fixed column widths so populated rows remain on one page');
    const exactCount = Object.keys(result.exactHeights)
      .reduce((n, k) => n + result.exactHeights[k], 0);
    t.soft(exactCount > 100,
      'the table uses exact compact line spacing so its final rows remain on page one',
      JSON.stringify(result.exactHeights));
    t.soft(Object.keys(result.exactHeights).length === 1,
      'and one height throughout, so the sheet does not stretch in patches',
      JSON.stringify(result.exactHeights));
    t.softEq(result.clippedNames.join('; '), '',
      'every name the app writes fits inside its own row height, so nothing is cut off on paper '
      + 'while the app reports it printed');
    t.soft(/SGT ADMIN[\s\S]*SGT RECEPTION[\s\S]*SGT FIRST[\s\S]*SGT CG[\s\S]*SGT SECOND/.test(result.text),
      'all five supervisor positions populate the administrative form');
    /* Counted off the dialog the supervisor actually sees rather than off the source of the
       function that builds it. The source count broke as soon as the three choices were built by
       a shared helper, which changed nothing about the dialog. */
    t.soft(result.printOptionCount === 3 && result.printOptionCss,
      'all three print choices are rendered with the same one-row option style',
      String(result.printOptionCount));
    // The SO number rides with the name on the form -- "DOE, JOHN - #123456".
    t.soft(/DOE, JOHN - #123456[\s\S]*Grant Medical Center[\s\S]*WATCH/.test(result.text),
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
    /* One cross-out, not one per line. The form's printed 1, 2, 3 come off every box now, so
       there are no longer separate lines to strike through -- and a closed unit reads the same
       either way. */
    t.soft(/Female Orientation \(B1\)[\s\S]*XXXXXXXX/.test(result.text)
      && (result.text.match(/XXXXXXXX/g) || []).length === 1,
      'a closed housing unit is crossed out, once -- there are no separate printed lines to '
      + 'strike through any more', String((result.text.match(/XXXXXXXX/g) || []).length));
    // A non-breaking space holds "1." to its name so Word cannot wrap a pair between the two.
    t.soft(/Male Inmate Workers \(B2\)[\s\S]*1\.\u00A0BRAVO/.test(result.text),
      'B2 is filled in its existing template cell');
    /* A post matched to a box only by how close the two names score does NOT get to rename the
       box. JK-B2 scores against "Male Inmate Workers (B2)" today; tomorrow a differently named
       post may score higher, and the form would read as a different unit each morning with
       nothing on the sheet saying why. The form's own label stands unless somebody linked it by
       hand -- see the block below, where an explicit link does rename. */
    t.soft(/Male Inmate Workers \(B2\)/.test(result.text) && !/JK-B2/.test(result.text),
      'but the form keeps its own label -- a name match is not permission to rename the box');
    t.soft(/Control Center[\s\S]*1\.\u00A0CONTROL/.test(result.text),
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
        packedNoWrap: (() => {
          const cell = cellsOf(at).find((c) => (c.textContent || '').indexOf('SMITH') >= 0);
          return cell ? cell.getElementsByTagNameNS(W, 'noWrap').length : -1;
        })(),
      };
    });

    const box = out.row.find((c) => c.indexOf('SMITH') >= 0) || '';
    /* The space after each number is a non-breaking one. Word wraps this box when a pair is long,
       and a normal space there lets it break between "2." and the name -- leaving a bare "2." at
       the end of one line and the deputy on the next, which is the same misreading the stationary
       numbers caused. */
    t.softEq(box, '1.\u00A0SMITH / 2.\u00A0JONES',
      'both deputies are in the post\'s own box, numbered, each number tied to its name',
      JSON.stringify(out.row));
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
    /* Asked of the packed cell itself, not of every cell in its row. The row also holds the
       other column's post, and whether THAT box may wrap says nothing about this one. */
    t.softEq(out.packedNoWrap, 0,
      'and the cell may wrap, which is what makes the extra height do anything',
      String(out.packedNoWrap));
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
    t.softEq(out.cell, '1.\u00A0DETOX',
      'a single name is numbered the same way a packed pair is -- one box, one form of it');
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
  // So every printed number comes off the form, and one is written back only beside a real
  // deputy -- in a filled box and an empty one alike.
  //
  // The first version of this kept the numbers on posts with nobody assigned, on the reasoning
  // that they are the blank lines a supervisor writes on. That was the wrong call: it means the
  // same empty box prints with numbers or without depending on whether the app happens to have a
  // post behind it, and a supervisor reading the sheet has no way to tell which they are looking
  // at. One rule, no exception to learn.
  await withApp(base, {
    init: seed({
      posts: [
        // Six lines on the form, one deputy. Five printed numbers to answer for.
        { name: 'Control Center', min: 1 },
        // Three lines, nobody on it.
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

    t.softEq(out.filledLine1, '1.\u00A0DETOX', 'the one deputy on the post is numbered 1');
    t.softEq((out.filledBelow || []).join('|'), '|||',
      'and the form\'s own 2, 3, 4, 5 underneath are cleared -- a bare number reads as a deputy '
      + 'who failed to print', JSON.stringify(out.filledBelow));

    t.softEq(out.emptyLine1, '',
      'a post with nobody on it shows no number either', JSON.stringify(out.emptyLine1));
    t.softEq((out.emptyBelow || []).join('|'), '|',
      'nor on the lines below it -- the rule holds everywhere on the sheet, so a supervisor '
      + 'reading it never has to work out whether a number means a deputy or a blank line',
      JSON.stringify(out.emptyBelow));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a link fills a box; it does not rename it -------------------------------------------------
  // This block used to assert the opposite: that linking a box made the printed sheet carry the
  // post's name over the form's label. That turned out to be the cause of the worst bug this app
  // has had -- a supervisor relabelled boxes in Word, uploaded the form, saw the new names on the
  // print map, and printed the old ones. Two names for one box, and the half you could check was
  // not the half that reached admin.
  //
  // The form's label owns the box. A link says whose deputies go in it, nothing more. Renaming a
  // box is done to the form itself, where the map and the sheet both read it from -- spec 35.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Rover 4', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'Rover 4' }],
    }),
  }, async (page, pageErrors) => {
    const text = await page.evaluate(async (d) => {
      current.date = d;
      await refreshAdminPrintGroups(false);
      const group = (cachedAdminPrintGroups || [])
        .find((g) => /Male Programming/.test(g.label || ''));
      state.adminPrintMap = state.adminPrintMap || {};
      state.adminPrintMap[adminPrintGroupKey(group.label)] =
        state.posts.find((p) => p.name === 'Rover 4').id;
      showTab('today'); renderAll();
      const parts = await unzipBytes((await buildAdminTemplateBytes()).buffer);
      return new DOMParser().parseFromString(
        new TextDecoder().decode(parts['word/document.xml']), 'application/xml')
        .documentElement.textContent;
    }, DAY);

    t.soft(/Male Programming \(F4\)[\s\S]*1\.\u00A0ZALIPKSI/.test(text),
      'a linked box prints the form\'s own label with the linked post\'s deputy beside it');
    t.soft(!/Rover 4/.test(text),
      'and not the post\'s name -- the sheet names each box once, the way the form does');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- throwing away every box choice asks first ------------------------------------------------
  // A red button between two harmless ones, on a page supervisors are being told to go and look at,
  // that wiped every box anyone had pointed by hand -- on one press, with nothing asked.
  //
  // The cost is worse than losing the choices. A post that only prints because somebody pointed a
  // box at it has nowhere to print once they are gone, so the press can take deputies off the sheet
  // without a word. The question now says how many choices go and who stops printing.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Rover 4', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'Rover 4' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      current.date = d;
      setupOpen = true; applySetupMode();
      await refreshAdminPrintGroups(false);
      const g = (cachedAdminPrintGroups || [])
        .find((x) => /Male Programming/.test(x.label || ''));
      state.adminPrintMap = {};
      state.adminPrintMap[adminPrintGroupKey(g.label)] =
        state.posts.find((p) => p.name === 'Rover 4').id;
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 250));

      const press = () => Array.from(document.querySelectorAll('#pane-printmap button'))
        .find((b) => /Undo all my box choices/.test(b.textContent));
      const label = press() ? press().textContent.trim() : null;
      press().click();
      await new Promise((r) => setTimeout(r, 250));
      const asked = ((document.getElementById('modalBody') || {}).textContent || '')
        + ' ' + ((document.getElementById('modalTitle') || {}).textContent || '');
      Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => b.textContent.trim() === 'Cancel').click();
      await new Promise((r) => setTimeout(r, 150));
      const keptAfterCancel = Object.keys(state.adminPrintMap).length;

      press().click();
      await new Promise((r) => setTimeout(r, 250));
      Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => /Undo them all/.test(b.textContent)).click();
      await new Promise((r) => setTimeout(r, 200));
      return { label, asked, keptAfterCancel,
        keptAfterConfirm: Object.keys(state.adminPrintMap).length };
    }, DAY);

    t.softEq(out.label, 'Undo all my box choices',
      'the button says what it undoes, in the words the rest of the page uses');
    t.soft(/\b1\b/.test(out.asked),
      'the question says how many choices it would throw away', out.asked);
    t.soft(/Rover 4/.test(out.asked) && /nowhere to print/.test(out.asked),
      'and names the post that would stop printing, which is the part that costs somebody '
      + 'something', out.asked);
    t.softEq(out.keptAfterCancel, 1,
      'saying no keeps them -- this used to happen on the press, with nothing asked');
    t.softEq(out.keptAfterConfirm, 0, 'and saying yes still does the thing');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a spare line taken over as a post stops looking spare ------------------------------------
  // The issued form shades its unused lines grey, so they read as "nothing here". Turning one into
  // a post put the name in a grey box sitting among white ones, and on paper that reads as a line
  // nobody filled in -- the opposite of what had just happened. Michael saw it on a printed sheet.
  //
  // The rest of the form's shading is admin's and is left alone: only the line being taken over
  // changes, and only because it is no longer a spare line.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Control Center', min: 1 }],
      deputies: [
        { name: 'KESTREL', group: 'M/T', post: 'Control Center', certified: true },
        { name: 'ZALIPKSI', group: 'M/T' },
      ],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      current.date = d;
      await refreshAdminPrintGroups(false);
      const min = {};
      state.shifts.forEach((sh) => { min[sh.id] = 1; });
      const p = { id: uid('po'), name: 'ROVER F BLOCK', area: '', certs: [], min, order: {},
        closed: false, days: [] };
      state.posts.push(p);
      /* Row 13, column 0 is one of the lines the form draws spare and shades. */
      adminPrintExtras()[extraKey(13, 0)] = p.id;
      const dep = state.deputies.find((x) => x.name === 'ZALIPKSI');
      dayRecord(d, true).moves[dep.id] = p.id;
      saveState(); renderAll();

      const doc = new DOMParser().parseFromString(new TextDecoder().decode(
        (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
        'application/xml');
      const rows = wordTableRows(doc);
      const look = (r, c) => {
        const cell = Array.from(rows[r].children).filter((n) => n.localName === 'tc')[c];
        const shd = cell.getElementsByTagNameNS(W, 'shd')[0];
        return { text: (cell.textContent || '').trim(),
          fill: shd ? shd.getAttributeNS(W, 'fill') : '' };
      };
      return { label: look(13, 0), blank: look(13, 1), otherSpare: look(15, 0) };
    }, DAY);

    t.softEq(out.label.text, 'ROVER F BLOCK', 'the spare line carries the post name');
    t.softEq(out.blank.text, '1.\u00A0ZALIPKSI', 'and the deputy on it');
    t.softEq(out.label.fill, '',
      'and the grey is off the name box, because it is a post box now and not a spare line',
      JSON.stringify(out.label));
    t.softEq(out.blank.fill, '', 'off the deputy box beside it too', JSON.stringify(out.blank));
    t.softEq(out.otherSpare.fill, 'D9D9D9',
      'while a spare line nobody has taken keeps the grey the form gave it -- the shading is '
      + 'admin\'s and only the line being used changes', JSON.stringify(out.otherSpare));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a name never prints on grey ---------------------------------------------------------------
  // The issued form shades some of its blanks D9D9D9 -- scattered rather than to a pattern: one
  // name blank on a housing box, one of the supervisor boxes, the spare lines. A name written into
  // one of those printed on grey while the identical name in the box beside it printed on white.
  // Michael saw it as the words having a shaded background inside an otherwise white block.
  //
  // The rule is in setWordCell, so it holds everywhere the app writes rather than at the three
  // places this was noticed. What it must NOT do is tidy up the form generally: a blank the app
  // leaves blank keeps the shading, because there it still means what the form meant by it.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'Control Center', min: 1 }],
      deputies: [
        { name: 'KESTREL', group: 'M/T', post: 'Control Center', certified: true },
        { name: 'TAMBLYN', group: 'M/T' },
      ],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      current.date = d;
      await refreshAdminPrintGroups(false);
      const min = {};
      state.shifts.forEach((sh) => { min[sh.id] = 1; });
      const p = { id: uid('po'), name: 'B1 ROVER', area: '', certs: [], min, order: {},
        closed: false, days: [] };
      state.posts.push(p);
      /* And a post taken over a spare line the form greys -- row 10 carries both the cell shading
         and the darkGray highlighter. */
      const spare = { id: uid('po'), name: 'SPARE ROVER', area: '', certs: [],
        min: Object.assign({}, min), order: {}, closed: false, days: [] };
      state.posts.push(spare);
      adminPrintExtras()[extraKey(10, 0)] = spare.id;
      /* Row 9's name blank is one the form shades. */
      const box = (cachedAdminPrintGroups || [])
        .find((x) => x.startRow === 9 && x.labelCol === 0);
      state.adminPrintMap[adminPrintGroupKey(box.label)] = p.id;
      dayRecord(d, true).moves[state.deputies.find((x) => x.name === 'TAMBLYN').id] = p.id;
      saveState(); renderAll();

      const doc = new DOMParser().parseFromString(new TextDecoder().decode(
        (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
        'application/xml');
      const rows = wordTableRows(doc);
      const look = (r, c) => {
        const cell = Array.from(rows[r].children).filter((n) => n.localName === 'tc')[c];
        const shd = cell.getElementsByTagNameNS(W, 'shd')[0];
        return { text: (cell.textContent || '').trim(),
          fill: shd ? shd.getAttributeNS(W, 'fill') : '' };
      };
      /* Every cell on the sheet that ends up carrying text, and whether any of it is printed on
         grey -- by cell shading OR by the highlighter. The form greys its spare lines both ways at
         once, and a sweep that only knew about one of them reported a clean sheet while the names
         were still sitting on dark grey bars. */
      const onGrey = [];
      rows.forEach((row, r) => {
        Array.from(row.children).filter((n) => n.localName === 'tc').forEach((cell, c) => {
          const text = (cell.textContent || '').trim();
          if (!text) return;
          const shd = cell.getElementsByTagNameNS(W, 'shd')[0];
          const fill = shd ? shd.getAttributeNS(W, 'fill') : '';
          const lit = cell.getElementsByTagNameNS(W, 'highlight').length;
          if (fill === 'D9D9D9') onGrey.push(r + ':' + c + ' shaded "' + text + '"');
          if (lit) onGrey.push(r + ':' + c + ' highlighted "' + text + '"');
        });
      });
      return { filled: look(9, 1), stillSpare: look(13, 0), header: look(55, 0), onGrey,
        sparePost: look(10, 0) };
    }, DAY);

    t.softEq(out.filled.text, '1.\u00A0TAMBLYN', 'the deputy prints in the box');
    t.softEq(out.filled.fill, '',
      'and not on the grey the form had drawn that blank with', JSON.stringify(out.filled));
    t.softEq(out.onGrey.join('; '), '',
      'and nothing anywhere on the sheet ends up printed on grey', JSON.stringify(out.onGrey));

    t.softEq(out.sparePost.text, 'SPARE ROVER',
      'a post taken over a spare line carries its name');
    t.softEq(out.sparePost.fill, '',
      'without the grey the form drew that line with', JSON.stringify(out.sparePost));

    t.softEq(out.stillSpare.fill, 'D9D9D9',
      'a blank the app leaves blank keeps its shading -- the form means something by it and this '
      + 'is not a licence to tidy the form up', JSON.stringify(out.stillSpare));
    t.softEq(out.header.fill, 'BFBFBF',
      'and the section headings keep theirs', JSON.stringify(out.header));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
