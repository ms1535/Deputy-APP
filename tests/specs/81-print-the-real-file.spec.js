'use strict';
// "When the print option was added for the shift handoff green buttons it doesn't print from
//  the Excel or Word file, it prints a PDF version, which is not what I wanted."
//
// Opened from the Post Monitor server (tools/imacs-roster), the page has
// window.postMonitorPrintFile, added by the server as it hands the page out. Print It after a
// save then sends the file just saved -- the .xlsx or .docx itself -- and the server has Windows
// print it with Excel or Word. The app's own paper layout is not used. If the server says no,
// the paper copy prints instead and the deputy is told why. Opened without the server, nothing
// changes (spec 74).

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'Print It sends the saved Excel or Word file itself';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const run = (fn, serverAnswer) => page.evaluate(async ({ fn, serverAnswer }) => {
      currentRoster = [{ id: '0100001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      document.getElementById('postInput').value = 'E5';
      const asked = [];
      let paper = 0;
      const sent = [];
      window.print = () => { paper++; };
      appAlert = async (m) => { asked.push('ALERT ' + m); };
      appConfirm = async (m) => {
        asked.push(m);
        if (/now\?/.test(m)) return true;
        if (/Did the .* print\?/.test(m)) return true;
        return false;
      };
      // The save itself is not the subject here; the real saveSheetFile still runs over it.
      saveFormFile = async () => ({ where: 'Deputy APP', note: '' });
      window.postMonitorPrintFile = async (bytes, name) => {
        sent.push({ name, n: bytes.length, zip: bytes[0] === 0x50 && bytes[1] === 0x4b });
        return serverAnswer;
      };
      const before = log.length;
      await window[fn]();
      delete window.postMonitorPrintFile;
      return { asked, paper, sent, logged: log.slice(before).map((e) => e.text) };
    }, { fn, serverAnswer });

    for (const [fn, what, ext, logLine] of [
      ['exportRecSheetXLSX', 'rec sheet', 'xlsx', 'REC SHEET PRINTED'],
      ['exportFloorboardXLSX', 'floorboard', 'xlsx', 'FLOORBOARD PRINTED'],
      ['exportMovementSheetDOCX', 'movement sheet', 'docx', 'MOVEMENT SHEET PRINTED'],
    ]) {
      let r = await run(fn, { ok: true, message: 'sent to Excel' });
      t.ok(r.sent.length === 1 && r.sent[0].name.endsWith('.' + ext) && r.sent[0].zip && r.sent[0].n > 1000,
        `${what}: Print It sends the saved .${ext} itself`, JSON.stringify(r.sent));
      t.eq(r.paper, 0, `${what}: and not the app's paper layout`);
      t.ok(r.logged.some((l) => l.startsWith(logLine)), `${what}: a yes to "did it print" is logged`, r.logged.join(' | '));

      r = await run(fn, { ok: false, error: 'Windows would not print it' });
      t.ok(r.asked.some((m) => /^ALERT Could not send .* Windows would not print it/.test(m)) && r.paper === 1,
        `${what}: if the server cannot print it, the deputy is told why and the paper copy prints`, r.asked.join(' | '));
    }
    // No server: the deputy is told up front that Print It will be the paper copy, and why.
    const noServer = await page.evaluate(async () => {
      currentRoster = [{ id: '0100001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      document.getElementById('postInput').value = 'E5';
      const asked = [];
      window.print = () => {};
      appAlert = async () => {};
      appConfirm = async (m) => { asked.push(m); return false; };
      saveFormFile = async () => ({ where: 'Deputy APP', note: '' });
      delete window.postMonitorPrintFile;
      await exportRecSheetXLSX();
      return asked.find((m) => /now\?/.test(m)) || '';
    });
    t.ok(/cannot send the Excel\/Word file to the printer/.test(noServer) && /desktop "Post Monitor" shortcut/.test(noServer),
      'without the server the offer says the Excel file cannot be printed from this window, and how to fix it', noServer);
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
