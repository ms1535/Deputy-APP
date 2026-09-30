'use strict';
// "I thought we made the post monitor able to print straight when we hit the green button."
// Only the inventory offered to print after saving. Now the three End of Shift Paperwork saves
// do too: the file is saved, then "Print the ... now?" -- Print It prints the paper layout (the
// same as the 🖨️ button), Done doesn't. "Did it print?" is still asked, and only a yes is logged.
//
// The names are invented.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'the paperwork buttons save, then offer to print';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const run = (fn, answer) => page.evaluate(async ({ fn, answer }) => {
      currentRoster = [{ id: '0100001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      document.getElementById('postInput').value = 'E5';
      const asked = [];
      let printed = 0;
      window.print = () => { printed++; };
      appAlert = async (m) => { asked.push('ALERT ' + m); };
      appConfirm = async (m) => {
        asked.push(m);
        if (/now\?/.test(m)) return answer;           // the offer after saving
        if (/Did the .* print\?/.test(m)) return true; // it printed
        return false;
      };
      saveSheetFile = async () => ({ where: 'Deputy APP', note: '' });
      const before = log.length;
      await window[fn]();
      return { asked, printed, logged: log.slice(before).map((e) => e.text) };
    }, { fn, answer });

    for (const [fn, what, logLine] of [
      ['exportRecSheetXLSX', 'rec sheet', 'REC SHEET PRINTED'],
      ['exportFloorboardXLSX', 'floorboard', 'FLOORBOARD PRINTED'],
      ['exportMovementSheetDOCX', 'movement sheet', 'MOVEMENT SHEET PRINTED'],
    ]) {
      let r = await run(fn, true);
      t.ok(r.asked.some((m) => /saved to Deputy APP/.test(m) && new RegExp(`Print the ${what} now\\?`).test(m)),
        `${what}: the save says where it went and offers to print`, r.asked.join(' | '));
      t.eq(r.printed, 1, `${what}: Print It prints it`);
      t.ok(r.logged.some((l) => l.startsWith(logLine)), `${what}: and a yes to "did it print" goes on the log`, r.logged.join(' | '));

      r = await run(fn, false);
      t.eq(r.printed, 0, `${what}: Done does not print`);
      t.ok(!r.logged.some((l) => l.startsWith(logLine)), `${what}: and nothing printed is logged`);
    }
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
