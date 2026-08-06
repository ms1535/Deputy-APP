'use strict';
// "On the movement sheet, is it possible to fit the SO# in the name section as well?"
//
// It is, but the Name box on SHR-CC-25 is 2448 twips -- about 1.7 inches -- and a name plus a
// seven-digit number does not fit in it. A cell that overruns wraps onto a second line and
// takes the row's height with it, and twenty-five taller rows is a second page of a one-page
// form. So the column was widened by 600 twips and the Remarks column, which now carries a
// two-digit count, gave them up: the table is the same total width and still fits the page.
//
// And where even that isn't enough -- a hyphenated surname with a long first name -- the
// first name drops to an initial rather than the row growing.

const { withApp } = require('../lib');

const sheet = (page, rows, roster) => page.evaluate(async ({ rows, roster }) => {
  appAlert = async () => {}; appConfirm = async () => true;
  document.getElementById('postInput').value = 'E5';
  document.getElementById('officerInput').value = 'Dep. Simms #1535';
  currentRoster = roster;
  movementLog = rows;
  window.__doc = null;
  saveSheetFile = async (b) => { window.__doc = b; return { where: 'test', note: '' }; };
  await exportMovementSheetDOCX();
  // The .docx is a STORE-only zip written by hand, so the document part can be read straight
  // back out of it without a zip library.
  const text = new TextDecoder('latin1').decode(window.__doc);
  const start = text.indexOf('<w:document');
  return text.slice(start, text.indexOf('</w:document>') + 13);
}, { rows, roster });

const nameCells = (xml) => {
  const rows = xml.match(/<w:tr>[\s\S]*?<\/w:tr>/g) || [];
  return rows.map((r) => {
    const cells = r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || [];
    if (cells.length !== 6) return null;
    return (cells[3].match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [])
      .map((t) => t.replace(/<[^>]*>/g, '')).join('');
  }).filter((v) => v !== null);
};

exports.name = 'the SO number on the movement sheet';

exports.run = async (base, t) => {
  await withApp(base, {}, async (page, pageErrors) => {
    const xml = await sheet(page, [
      { timeIn: '', timeOut: '0815', destination: 'Court', name: 'ALPHA, ANDREW', cell: '1A', so: '0443608', remarks: '29' },
      // Written before the app kept the number: looked up from the roster on the way out.
      { timeIn: '', timeOut: '0930', destination: 'Medical', name: 'BRAVO, BRENDAN', cell: '1B', remarks: '28' },
      // Never had one -- IMPORTED is the parser's placeholder, not a number.
      { timeIn: '1000', timeOut: 'X', destination: 'FROM: Booking', name: 'CHARLIE, MARCUS', cell: '1C', so: 'IMPORTED', remarks: '30' },
      // Too long for the box even after widening it.
      { timeIn: '', timeOut: '1100', destination: 'Hospital', name: 'DELACRUZ-MARTINEZ, CHRISTOPHER', cell: '4G', so: '0110866', remarks: '27' },
    ], [
      { id: '0443608', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
      { id: '0039195', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] },
      { id: 'IMPORTED', cell: '1C', name: 'CHARLIE, MARCUS', tags: [] },
      { id: '0110866', cell: '4G', name: 'DELACRUZ-MARTINEZ, CHRISTOPHER', tags: [] },
    ]);

    const names = nameCells(xml).filter(Boolean);
    t.soft(names[1] === 'ALPHA, ANDREW #0443608', 'the number goes in the name box', names[1]);
    t.soft(names[2] === 'BRAVO, BRENDAN #0039195',
      'a row written before the app kept it is filled in from the roster', names[2]);
    t.soft(names[3] === 'CHARLIE, MARCUS',
      'and a man with no number on file gets his name and nothing invented', names[3]);
    t.soft(names[4] === 'DELACRUZ-MARTINEZ, C #0110866',
      'a name too long for the box loses the first name, not the number', names[4]);
    t.soft(names.every((n) => n.length <= 29), 'nothing written is wider than the box',
      JSON.stringify(names.filter((n) => n.length > 29)));

    // The column had to come from somewhere, and the table has to stay the same width or the
    // form no longer prints as one page.
    const grid = (xml.match(/<w:gridCol w:w="(\d+)"\/>/g) || []).map((g) => +g.replace(/\D/g, ''));
    const log = grid.slice(-6);
    t.eq(log[3], 3048, 'the Name column is wider');
    t.eq(log[5], 2491, 'and Remarks gave up exactly what Name gained');
    t.eq(log.reduce((a, b) => a + b, 0), 1051 + 1296 + 2160 + 2448 + 1469 + 3091,
      'so the table is the width it always was');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Every path that writes a movement row has to carry the number, or the lookup is doing all
  // the work and stops working the moment somebody leaves the roster.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await page.evaluate(async () => {
      appConfirm = async () => true; appAlert = async () => {};
      currentRoster = [{ id: '0443608', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      saveRosterData(); filterRoster();
      deadline = Date.now() + 600000; lastRoundCompleteTime = new Date();
      log.push({ type: 'event', time: new Date(), text: 'BEGINNING COUNT 1' });
      movementLog = [];

      appPrompt = async () => '1A';
      appSelect = async () => 'Court';
      appDateTime = async (m, d) => d;
      await handleEscortClick();

      appPrompt = async () => 'Released';
      await deleteInmate(0);        // gone from the roster, so no lookup can save it

      return movementLog.map((m) => ({ name: m.name, so: m.so }));
    });
    t.soft(rows.length === 2, 'two rows written', JSON.stringify(rows));
    t.soft(rows.every((r) => r.so === '0443608'),
      'both carry the SO number in the row itself', JSON.stringify(rows));
  });
};
