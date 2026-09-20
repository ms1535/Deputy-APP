'use strict';
// The failure this is here to stop: a supervisor relabels a box in Word, uploads the form, sees
// the new name on the print map -- and the printed sheet comes out with the old name on it.
//
// That is the worst shape a bug can take in this app. The screen and the paper disagreed, and the
// half you could check was not the half that went to admin. It looked like the upload had not
// taken at all, so the obvious next move is to upload it again, which changes nothing.
//
// The cause was two names for one box. The print map draws the label straight off the form. The
// export used to overwrite that label with the linked post's name on its way out, so any box the
// supervisor had linked printed the name it had on the schedule instead of the name on the form.
//
// The form's label owns the box now, on screen and on paper alike. A link only says whose
// deputies go in it.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';

exports.name = 'an uploaded form prints the labels it was uploaded with';

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: [{ name: 'OLD ROVER NAME', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'OLD ROVER NAME' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
// The supervisor's own copy of the form: one box renamed from what admin issued.
    const relabelTemplate = async (from, to) => {
      const orig = base64Bytes(ADMIN_TEMPLATE_B64);
      const entries = await unzipBytes(
    orig.buffer.slice(orig.byteOffset, orig.byteOffset + orig.byteLength));
      const doc = new DOMParser().parseFromString(
    new TextDecoder().decode(entries['word/document.xml']), 'application/xml');
      const rows = wordTableRows(doc);
      for (let r = 5; r < 48; r++) {
    [0, 2].forEach((c) => {
      if (new RegExp(from).test(wordCellText(rows, r, c))) setWordCell(doc, rows, r, c, to);
    });
      }
      entries['word/document.xml'] = new TextEncoder()
    .encode(new XMLSerializer().serializeToString(doc));
      const db = await getDB();
      await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(zipStored(entries), ADMIN_TEMPLATE_STORE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
      });
      cachedAdminPrintGroups = null;
      cachedAdminPrintCells = null;
      adminPrintGroupsLoading = null;
      if (typeof adminPrintGroupsGeneration === 'number') adminPrintGroupsGeneration += 1;
      await refreshAdminPrintGroups(true);
    };

    const printedText = async () => new DOMParser().parseFromString(
      new TextDecoder().decode(
    (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
      'application/xml').documentElement.textContent;


      current.date = d;
      await relabelTemplate('Male Programming', 'NEW F4 LABEL');

      // Link the renamed box to a post whose name on the schedule is still the old one.
      const group = (cachedAdminPrintGroups || [])
        .find((g) => /NEW F4 LABEL/.test(g.label || ''));
      state.adminPrintMap = {};
      state.adminPrintMap[adminPrintGroupKey(group.label)] =
        state.posts.find((p) => p.name === 'OLD ROVER NAME').id;
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 250));

      const map = (document.querySelector('#pane-printmap') || {}).textContent || '';
      const sheet = await printedText();

      /* Renaming the box from the map itself must land in the same one place. Guarded so a
         build without it still reports the four checks above rather than throwing over them --
         those are the ones that say whether an uploaded form prints as uploaded. */
      let afterRename = '';
      if (typeof renameWordFormLabel === 'function') {
        await renameWordFormLabel(group.startRow, group.labelCol, 'RENAMED ON THE MAP',
          group.label);
        afterRename = await printedText();
      }

      return {
        mapLabel: /NEW F4 LABEL/.test(map),
        sheetLabel: /NEW F4 LABEL/.test(sheet),
        sheetOldPostName: /OLD ROVER NAME/.test(sheet),
        sheetDeputy: /ZALIPKSI/.test(sheet),
        renameOnPaper: /RENAMED ON THE MAP/.test(afterRename),
        renameKeptDeputy: /ZALIPKSI/.test(afterRename),
        renameDroppedOld: !/NEW F4 LABEL/.test(afterRename),
      };
    }, DAY);

    t.soft(out.mapLabel, 'the print map shows the label the form was uploaded with');
    t.soft(out.sheetLabel,
      'and so does the printed sheet -- this is the one that used to disagree');
    t.soft(!out.sheetOldPostName,
      'the linked post\'s own name does not print over the form\'s label, which is what made '
      + 'an upload look like it had never taken');
    t.soft(out.sheetDeputy,
      'while the deputies that link puts in the box still print, because that is all a link is for');

    /* Renaming from the map has to reach the template, because the template is the single copy
       the map and the sheet both read. Renaming only the post would show on Today and never
       reach paper -- the same split this spec exists to stop, from the other direction. */
    t.soft(out.renameOnPaper && out.renameDroppedOld,
      'a rename made on the print map reaches the printed sheet, and the old label is gone');
    t.soft(out.renameKeptDeputy,
      'and the box keeps its link through the rename, rather than being correctly named with '
      + 'nobody in it');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
