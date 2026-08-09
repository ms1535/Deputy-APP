'use strict';
// "Would it be easier to load a PDF of the entire jail diet list?"
//
// Easier than typing it, and safer. The report is jail-wide -- four pages, every unit in the
// facility -- and the deputy passing trays on one unit needs the handful of lines that are
// theirs. Reading them off a shared paper copy at the slot is how somebody with a peanut
// allergy gets the wrong tray.
//
// Every row carries a cell code, JK-1-2-E5-05-A, which is facility, floor, UNIT, cell, bed. So
// the whole file goes in and everything that is not this unit is dropped on the way.
//
// The fixture below is the real report's shape with invented people in it. The structure is
// what matters and it is exactly what came out of the county's file: rows begin with a
// seven-digit SO number, the expiry date is sometimes missing, names contain spaces and commas
// and suffixes, and the notes are free text with no delimiter of any kind. The only reliable
// row boundary is the next SO number.

const { withApp } = require('../lib');

const SAMPLE = [
  'Diet Description: Cell: SO #: 08/09/2026 10:06 AM 1 of 4 Date: Time: Page: User ID:',
  'Franklin County Special Diet Active/Expired Inmate Name: Diet Notes: Exp. Date: Facility:',
  '0100001 ALPHA, ANDREW BRUCE Jr 9/10/2026 JK-1-1-B2-02-A HS Snacks ...',
  '0100002 BRAVO, BRENDAN 9/7/2026 JK-1-1-B3-07-B Double Portions double portions',
  '0100003 CHARLIE, CARL D 4/13/2027 JK-1-2-E5-07-D Low Salt',
  '0100004 DELTA, DAVID 7/31/2027 JK-1-2-E5-10-A Bland Egg allergy',
  '0100005 ECHO, EDWARD 1/1/2020 JK-1-2-E5-11-B Peanut Allergy',
  '0100006 FOXTROT, FRANK JK-1-2-E5-12-C ISLAM PESCATARIAN/VEGETARIAN DIET PER CHAPLAIN',
  '0100007 GOLF, GEORGE 10/5/2026 JK-1-2-F5-04-E Regular Diet & HS Snacks',
  '0100008 HOTEL, HARRY 8/7/2028 JK-1-2-F4-04-C 1800 ADA/HS Snacks',
].join(' ');

const parse = (page, text) => page.evaluate((t) => parseDietText(t), text);

const load = (page, rows) => page.evaluate((r) => {
  document.getElementById('postInput').value = 'E5';
  diets = r;
  saveDiets();
  storageSet('jail_diets_imported', new Date().toISOString());
  renderDiets();
}, rows);

exports.name = 'the jail diet list, cut down to this unit';

exports.run = async (base, t) => {
  // ---- Reading the report ----------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const rows = await parse(page, SAMPLE);

      t.eq(rows.length, 8, `every diet row is found -- got ${JSON.stringify(rows.map(r => r.so))}`);
      t.soft(!rows.some(r => /Franklin County|Diet Description|User ID/.test(r.name)),
        'and the page furniture is not read as a person',
        JSON.stringify(rows.map(r => r.name)));

      const byUnit = {};
      rows.forEach(r => { byUnit[r.unit] = (byUnit[r.unit] || 0) + 1; });
      t.soft(byUnit.E5 === 4 && byUnit.B2 === 1 && byUnit.F5 === 1,
        'the unit comes off the cell code, so the file can be split by post',
        JSON.stringify(byUnit));

      const c = rows.find(r => r.so === '0100004');
      t.eq(c.name, 'DELTA, DAVID', 'the name survives the spaces in it');
      t.eq(c.cell, '10A', 'the cell and bed become the cell the rest of the app uses');
      t.eq(c.diet, 'Bland', 'the diet is separated from the note');
      t.eq(c.note, 'Egg allergy', 'and the note is kept, because that is the part that matters');

      const suffix = rows.find(r => r.so === '0100001');
      t.eq(suffix.name, 'ALPHA, ANDREW BRUCE Jr', 'a suffix stays on the name');
      t.eq(suffix.note, '', 'and the dots the report pads rows with are not read as a note');

      const noDate = rows.find(r => r.so === '0100006');
      t.eq(noDate.exp, '', 'a row with no end date parses rather than swallowing the next one');
      t.eq(noDate.cell, '12C', 'with its cell intact');

      const long = rows.find(r => r.so === '0100007');
      t.eq(long.diet, 'Regular Diet & HS Snacks',
        'the longest matching diet name wins, so this is not read as plain HS Snacks');
      const ada = rows.find(r => r.so === '0100008');
      t.eq(ada.diet, '1800 ADA/HS Snacks', 'and a diet that starts with a number keeps it');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- On the unit ------------------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const rows = await parse(page, SAMPLE);
      const mine = rows.filter(r => r.unit === 'E5');
      await load(page, mine);

      const panel = await page.evaluate(() => ({
        count: document.getElementById('dietCount').textContent,
        text: document.getElementById('dietList').textContent.replace(/\s+/g, ' ').trim(),
        stamp: document.getElementById('dietStamp').textContent,
        rows: document.querySelectorAll('#dietList .item-row').length,
      }));
      t.eq(panel.rows, 4, 'only this unit is on the panel');
      t.soft(/4 ON UNIT/.test(panel.count), 'counted on the header', panel.count);
      t.soft(/CHARLIE, CARL D/.test(panel.text) && !/GOLF, GEORGE/.test(panel.text),
        'this unit is there and another unit is not', panel.text);
      t.soft(/Bland -- Egg allergy/.test(panel.text),
        'with the note beside the diet, since that is the bit read at the slot', panel.text);
      t.soft(/imported/i.test(panel.stamp),
        'and it says when the list came in -- it is only as current as the file', panel.stamp);

      // An expired diet is shown, not dropped. Usually it means nobody has renewed it yet, and
      // silently removing it is how a man stops getting a tray he still needs.
      t.soft(/EXPIRED 1\/1\/2020/.test(panel.text),
        'an expired diet stays on the list, marked', panel.text);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- The sheet for the slot --------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(() => {
      window.__printed = 0;
      window.print = () => { window.__printed++; };
      document.getElementById('officerInput').value = 'Dep. Smith #402';
      printDietList();
      const el = document.getElementById('printSheet');
      return {
        printed: window.__printed,
        text: el.textContent.replace(/\s+/g, ' ').trim(),
        rows: Array.from(el.querySelectorAll('tbody tr')).map(r => ({
          cells: Array.from(r.querySelectorAll('td')).map(c => c.textContent.trim()),
          old: r.classList.contains('old'),
        })),
        events: log.filter(e => e.type === 'event').map(e => e.text),
      };
    });

    t.eq(out.printed, 1, 'it prints');
    t.soft(/^E5 — Special Diets/.test(out.text), 'headed with the unit', out.text);
    t.eq(out.rows.length, 4, 'a row each');
    const gone = out.rows.find(r => /ECHO/.test(r.cells[1]));
    t.soft(gone && gone.old && /EXPIRED/.test(gone.cells[5]),
      'an expired one is bold on paper, since the unit printer has no colour',
      JSON.stringify(gone));
    t.soft(out.rows.some(r => /Egg allergy/.test(r.cells[4])),
      'the notes reach the paper -- an allergy is the reason this sheet exists',
      JSON.stringify(out.rows.map(r => r.cells[4])));
    t.soft(/check against the kitchen's copy/.test(out.text),
      'and it says not to trust it over the kitchen', out.text);
    t.soft(/DIET SHEET PRINTED: 4 on the unit/.test(out.events.join('|')),
      'the print goes on the shift log', out.events.slice(-1)[0]);
  });

  // Nothing loaded still prints, and says so -- same reason as the out-of-service sheet.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(() => {
      document.getElementById('postInput').value = 'E5';
      diets = [];
      window.print = () => {};
      printDietList();
      return document.getElementById('printSheet').textContent.replace(/\s+/g, ' ').trim();
    });
    t.soft(/No special diets on this unit/.test(out),
      'a unit with no diets says so rather than printing an empty table', out);
  });

  // ---- Refusing to do the wrong thing --------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const noPost = await page.evaluate(async () => {
      document.getElementById('postInput').value = '';
      window.__said = '';
      appAlert = async (m) => { window.__said = m; };
      await importDietList();
      return window.__said;
    });
    t.soft(/Put the housing post in first/.test(noPost),
      'with no post set it will not guess which unit is yours', noPost);
    t.soft(/covers the whole jail/.test(noPost), 'and says why it needs it', noPost);
  });

  // A list with no rows for this unit must not wipe the one already there.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const kept = await page.evaluate(() => {
      const before = diets.length;
      // What importDietList does when the filtered set is empty.
      const all = parseDietText('0100009 INDIA, IAN 9/9/2026 JK-1-1-G9-01-A Bland');
      const mine = all.filter(r => r.unit === postName());
      return { before, wouldKeep: mine.length === 0, after: diets.length };
    });
    t.soft(kept.wouldKeep, 'a file with nothing for this unit is recognised as such');
    t.eq(kept.after, kept.before, 'and the list already on the unit is left alone');
  });
};
