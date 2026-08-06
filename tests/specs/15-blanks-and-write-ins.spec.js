'use strict';
// Two things about the supply request, both reported the same day.
//
// "The supply inventory form doesn't save and need to look for it every time." Four of the
// five county blanks kept a copy of whatever the deputy picked, in IndexedDB, so they only
// ever asked once. The supply request had no cache at all -- it went to the share, and when
// the share wasn't readable (which is every time the app is reopened, until the folder
// permission is allowed again) it opened a file picker. Every single time.
//
// "Some things aren't listed I type in, like asking for mattresses." The county blank has
// three ruled lines under Miscellaneous Supplies for exactly that. The app didn't use them.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

// A one-page PDF the size of the county blank, made in the browser. Not the real form --
// that isn't ours to check into a repo -- but the same page geometry, which is what the
// write-in positions are measured against.
const MAKE_BLANK = `async () => {
  ensurePdfLib();
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([612, 792]);
  return await doc.save();
}`;

// Reads the finished PDF back with the app's own bundled pdf.js, so the check is on what
// landed on the page rather than on what the code meant to draw.
const TEXT_ON_PAGE = `async (bytes) => {
  ensurePdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const content = await (await pdf.getPage(1)).getTextContent();
  return content.items.map((i) => ({ s: i.str, x: Math.round(i.transform[4]), y: Math.round(i.transform[5]) }));
}`;

exports.name = 'blank forms are only found once, and write-ins reach the paper';

exports.run = async (base, t) => {
  // ---- The blank is remembered ------------------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    // No folder linked -- the state the app is in every time it opens, before the permission
    // has been allowed again.
    const picks = await page.evaluate(async (mk) => {
      window.__asked = 0;
      appAlert = async () => {};
      const blank = await eval('(' + mk + ')')();
      // Stand in for the deputy going and finding the file.
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'input') {
          el.click = () => {
            window.__asked++;
            Object.defineProperty(el, 'files', { value: [{ arrayBuffer: async () => blank.buffer }] });
            el.onchange();
          };
        }
        return el;
      };
      const a = await getBlankPdf('house', 'Housekeeping Supply Request PDF');
      const b = await getBlankPdf('house', 'Housekeeping Supply Request PDF');
      return { asked: window.__asked, gotA: !!(a && a.length), gotB: !!(b && b.length) };
    }, MAKE_BLANK);

    t.soft(picks.gotA && picks.gotB, 'the blank is there both times');
    t.eq(picks.asked, 1, 'the supply request blank is looked for once, not every time');

    // And it survives the app being closed and reopened, which is the whole point.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof getBlankPdf === 'function');
    const afterReload = await page.evaluate(async () => {
      window.__asked = 0;
      appAlert = async () => {};
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'input') el.click = () => { window.__asked++; el.onchange(); };
        return el;
      };
      const buf = await getBlankPdf('house', 'Housekeeping Supply Request PDF');
      return { asked: window.__asked, got: !!(buf && buf.length) };
    });
    t.soft(afterReload.got, 'still there after the app is closed and reopened');
    t.eq(afterReload.asked, 0, 'and it does not ask again on the next shift');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Blanks picked before the five copies of this were made one must still be found -- the
  // stored ids did not change.
  await withApp(base, {}, async (page) => {
    const found = await page.evaluate(async () => {
      const db = await handoffDB();
      await new Promise((res) => {
        const tx = db.transaction('handles', 'readwrite');
        tx.objectStore('handles').put(new Uint8Array([37, 80, 68, 70]), 'csBlank');   // the old id
        tx.oncomplete = res;
      });
      const buf = await cachedBlankPdf('cellSearch', null);
      return buf ? Array.from(new Uint8Array(buf)) : null;
    });
    t.soft(JSON.stringify(found) === '[37,80,68,70]',
      'a cell search blank cached by an older build is still found', JSON.stringify(found));
  });

  // ---- Write-ins ---------------------------------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    const out = await page.evaluate(async ({ mk, rd }) => {
      const blank = await eval('(' + mk + ')')();
      await cachedBlankPdf('house', blank);
      window.__saved = null;
      saveFormFile = async (bytes) => { window.__saved = bytes; return { where: 'test', note: '' }; };
      appAlert = async (m) => { window.__said = m; };
      supplyKind = 'house';
      openSupplyRequest();

      // Nothing ordered and nothing written in: still refused.
      window.__said = '';
      await submitSupplyRequest();
      const refusedEmpty = /Nothing to order/.test(window.__said) && window.__saved === null;

      // A write-in on its own is a real order -- "mattresses" is the whole request.
      setSupReqMisc(0, 'n', 'Mattresses'); setSupReqMisc(0, 'q', '6');
      setSupReqMisc(2, 'n', 'Blankets');           // second line left blank on purpose
      document.getElementById('supReqBy').value = 'Dep. Smith #402';
      document.getElementById('supReqLoc').value = 'E5';
      await submitSupplyRequest();

      const text = await eval('(' + rd + ')')(Array.from(window.__saved || []));
      return {
        refusedEmpty,
        saved: !!window.__saved,
        text,
        remembered: JSON.parse(localStorage.getItem('jail_supply_writeins') || '[]'),
        logLine: (log.filter((e) => /SUPPLY REQUEST SUBMITTED/.test(e.text || '')).pop() || {}).text,
        boxes: document.querySelectorAll('#supReqMisc input[type=text]').length,
      };
    }, { mk: MAKE_BLANK, rd: TEXT_ON_PAGE });

    t.soft(out.refusedEmpty, 'an empty request is still refused');
    t.soft(out.saved, 'a request made only of write-ins still saves');
    t.eq(out.boxes, 3, 'three boxes, because the form has three lines');

    const at = (s) => out.text.find((i) => i.s.trim() === s);
    const mattresses = at('Mattresses'), six = at('6'), blankets = at('Blankets');
    t.soft(!!mattresses, 'the write-in is printed on the form', JSON.stringify(out.text));
    t.soft(!!six, 'with its quantity');
    t.soft(!!blankets, 'and so is the one two lines down');
    if (mattresses && six && blankets) {
      // Measured off the county blank: the three rules sit at y 157.1, 130.3 and 104.1.
      t.soft(Math.abs(mattresses.y - 160.6) < 2, 'on the first ruled line', String(mattresses.y));
      t.soft(Math.abs(six.y - mattresses.y) < 2, 'quantity on the same line as its item');
      t.soft(six.x > 500, 'and out at the right-hand end, like every printed row', String(six.x));
      // Line two was left empty; the second thing typed goes on the next line down, not
      // into the gap -- an empty ruled line in the middle is what a person would write.
      t.soft(Math.abs(blankets.y - 133.8) < 2, 'blanks close up rather than leaving a hole',
        String(blankets.y));
      t.soft(Math.abs(blankets.x - mattresses.x) < 2, 'both start at the same margin');
    }

    t.soft(out.remembered.indexOf('Mattresses') !== -1,
      'what was written in is remembered for next week', JSON.stringify(out.remembered));
    t.soft(/plus Mattresses \(6\), Blankets/.test(out.logLine || ''),
      'and the log names them rather than counting them', out.logLine);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The office blank carries the same three as real form fields.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    const fields = await page.evaluate(async (mk) => {
      ensurePdfLib();
      // A blank with the three fields the office form actually has.
      const doc = await PDFLib.PDFDocument.create();
      const pg = doc.addPage([612, 792]);
      const form = doc.getForm();
      ['Miscellaneous Supplies 1', 'Miscellaneous Supplies 2', 'Miscellaneous Supplies 3']
        .forEach((n, i) => form.createTextField(n).addToPage(pg, { x: 40, y: 150 - i * 26, width: 500, height: 18 }));
      await cachedBlankPdf('office', await doc.save());
      window.__saved = null;
      saveFormFile = async (b) => { window.__saved = b; return { where: 'test', note: '' }; };
      appAlert = async () => {};
      supplyKind = 'office';
      openSupplyRequest();
      setSupReqMisc(0, 'n', 'Mattresses'); setSupReqMisc(0, 'q', '6');
      await submitSupplyRequest();
      const out = await PDFLib.PDFDocument.load(window.__saved);
      return out.getForm().getFields().map((f) => [f.getName(), f.getText ? f.getText() : null]);
    }, MAKE_BLANK);
    const one = fields.find((f) => f[0] === 'Miscellaneous Supplies 1');
    t.soft(one && one[1] === 'Mattresses (6)', 'the office form gets it in its own field',
      JSON.stringify(fields));
  });
};
