'use strict';
// "What about a spot to print the post inventory from the app so you don't have to pull up the
//  folder and print it."
//
// SAVE COMPLETED PDF now offers PRINT IT, and PRINT LAST SAVED at the bottom of the inventory
// box prints the last one saved on this computer -- kept in IndexedDB, so it still prints with
// the share down. The filled form is drawn a page at a time into the print sheet with the
// bundled pdf.js, sized to fit one sheet, and goes through the same "Did it print?" as every
// other print.

const { withApp } = require('../lib');

// A one-page blank with the header fields the app fills, so the flattened copy has something
// on it. Not the county form -- just its page size and field names.
const MAKE_BLANK = async () => {
  ensurePdfLib();
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  for (const [name, y] of [['Date', 740], ['Housing Unit', 715], ['Shift', 690], ['Deputy', 665]]) {
    form.createTextField(name).addToPage(page, { x: 60, y, width: 200, height: 18 });
  }
  return await doc.save();
};

const SETUP = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'the post inventory prints from the app';

exports.run = async (base, t) => {
  await withApp(base, { init: SETUP }, async (page, pageErrors) => {
    const r = await page.evaluate(async (mk) => {
      const blank = await eval('(' + mk + ')')();
      getBlankPdf = async () => blank;
      window.__asked = []; window.__prints = 0; window.__sheet = null;
      let answer = true;
      appConfirm = async (m) => { window.__asked.push(String(m)); return /^Did the/.test(String(m)) ? true : answer; };
      appAlert = async (m) => { window.__asked.push('alert: ' + m); };
      window.print = () => {
        window.__prints++;
        const imgs = [...document.querySelectorAll('#printSheet img.ps-page')];
        window.__sheet = { n: imgs.length, png: imgs.every((i) => /^data:image\/png/.test(i.src)),
          w: imgs[0] && parseFloat(imgs[0].style.width), h: imgs[0] && parseFloat(imgs[0].style.height),
          page: (document.getElementById('printOrient') || {}).textContent || '' };
      };

      const out = {};
      // Nothing saved yet: says so, prints nothing.
      await printLastInventory();
      out.none = { prints: window.__prints, said: window.__asked.join(' | ') };

      // Save it: offered straight away, and yes prints it.
      window.__asked = [];
      await openPostInventory();
      invAllPresent();
      await submitPostInventory();
      out.offer = window.__asked.find((m) => /Print it now\?/.test(m)) || '';
      out.afterSave = { prints: window.__prints, sheet: window.__sheet };
      out.logged = log.filter((e) => /POST INVENTORY PRINTED/.test(e.text || '')).length;
      out.kept = !!(await readLastForm('inventory'));
      out.button = !!document.getElementById('invPrintLast');

      // Later, from the inventory box.
      window.__prints = 0; window.__sheet = null;
      await printLastInventory();
      out.again = { prints: window.__prints, sheet: window.__sheet };

      // An old one asks first; Cancel prints nothing.
      const last = await readLastForm('inventory');
      last.savedAtMs = Date.now() - 3 * 86400000;
      await storeLastForm('inventory', last);
      window.__prints = 0; window.__asked = []; answer = false;
      await printLastInventory();
      out.old = { prints: window.__prints, asked: window.__asked.join(' | ') };

      // Saying Done after a save prints nothing.
      window.__prints = 0; answer = false;
      await openPostInventory();
      invAllPresent();
      await submitPostInventory();
      out.done = window.__prints;
      return out;
    }, MAKE_BLANK.toString());

    t.ok(r.none.prints === 0 && /No inventory has been saved/.test(r.none.said),
      'nothing saved yet: it says so and prints nothing', r.none.said);
    t.ok(/Inventory saved to[\s\S]*Print it now\?/.test(r.offer), 'saving the inventory offers to print it', r.offer);
    t.eq(r.afterSave.prints, 1, 'yes opens the print dialog');
    t.ok(r.afterSave.sheet && r.afterSave.sheet.n === 1 && r.afterSave.sheet.png,
      'the filled form is on the print sheet, one image per page', JSON.stringify(r.afterSave.sheet));
    const s = r.afterSave.sheet || {};
    t.ok(s.w <= 195.9 && s.h <= 259.4 && s.w > 180 && /portrait/.test(s.page),
      'sized to fill one letter sheet inside the margins, portrait', JSON.stringify(s));
    t.eq(r.logged, 1, 'answered "yes, it printed", it goes on the log once');
    t.ok(r.kept, 'the last saved inventory is kept on this computer');
    t.ok(r.button, 'PRINT LAST SAVED is in the inventory box');
    t.ok(r.again.prints === 1 && r.again.sheet && r.again.sheet.n === 1, 'and prints it again later', JSON.stringify(r.again));
    t.ok(r.old.prints === 0 && /not today/.test(r.old.asked), 'one from another day asks first, and Cancel prints nothing', r.old.asked);
    t.eq(r.done, 0, 'Done after saving prints nothing');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
