'use strict';
// "Can we make it have a redundancy save, like save to the share drive and if it's not
//  reachable a folder to save locally? And if the share drive isn't reachable the files need
//  to be converted to PDF or the HP printer can't see the files from a thumb drive."
//
// Two halves of one bad shift.
//
// The first: when the share will not take a file the app already fell back -- to the browser's
// Downloads folder. On a shared county profile that is a junk drawer, and "it's in Downloads"
// is not an answer when you are looking for today's form among a year of everybody's. A folder
// picked once, on this machine, is somewhere a person can be told to look.
//
// The second is the part that cannot be solved by saving harder. Twenty-six of the things this
// app writes are already PDFs and print off a thumb drive today. Three are not: the rec sheet
// and floorboard are .xlsx and the movement sheet is .docx, and those are the three you would
// actually carry to the printer. There is no converter in here -- converting a workbook means a
// library that renders one, and this file stays one file. So the same data gets a paper layout,
// and Windows' own Print to PDF puts it on the thumb drive.

const { withApp } = require('../lib');

const seeded = `localStorage.setItem('jail_inventory_done','skip');`;

// A folder that refuses every write, the way a share does when the network has gone.
const DEAD_SHARE = `
  const gone = () => { const e = new Error('The unit folder did not answer');
                       e.name = 'FolderTimeoutError'; throw e; };
  window.__deadShare = {
    name: 'Deputy APP', kind: 'directory',
    queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFileHandle: gone, getDirectoryHandle: gone,
    entries: async function* () {},
  };
  // A local folder that takes them, and remembers what it was given.
  window.__localWrites = [];
  window.__localDir = {
    name: 'PostMonitorLocal', kind: 'directory',
    queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFileHandle: async (n) => ({
      name: n,
      createWritable: async () => ({
        write: async () => { window.__localWrites.push(n); }, close: async () => {},
      }),
    }),
  };
`;

const ROSTER = `
  document.getElementById('postInput').value = 'E5';
  document.getElementById('dutyNamesInput').value = 'Simms #1535';
  currentRoster = [
    { id: '0093341', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '0093342', cell: '1B', name: 'BRAVO, BRENDAN', tags: ['SP'] },
    { id: '', cell: '2A', name: 'CHARLIE, MARCUS', tags: [] },
  ];
  saveRosterData(); filterRoster();
`;

exports.name = 'when the share is down: somewhere to save, something to print';

exports.run = async (base, t) => {
  // ---- The file goes to the local folder, not Downloads ------------------------------------
  await withApp(base, { init: seeded + DEAD_SHARE }, async (page) => {
    const out = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      localDirHandle = window.__localDir;
      window.__downloaded = [];
      downloadBytes = (b, n) => { window.__downloaded.push(n); };
      const r = await saveFormFile(new Uint8Array(1), 'MiscUpdate_Alpha.pdf');
      return { where: r.where, note: r.note,
               local: window.__localWrites.slice(), downloaded: window.__downloaded.slice() };
    });

    t.eq(out.local.join(','), 'MiscUpdate_Alpha.pdf', 'the file lands in the local folder');
    t.eq(out.downloaded.length, 0, 'and is not also dropped in Downloads');
    t.eq(out.where, 'PostMonitorLocal', 'the deputy is told the folder by name');
    t.soft(/not answering|network|share is down/i.test(out.note),
      'with why it went there rather than the share', out.note);
    t.soft(/move across once the share is back/i.test(out.note),
      'and what is still owed -- the share is where anybody else can read it', out.note);
  });

  // With no local folder set, Downloads is still the backstop rather than nothing.
  await withApp(base, { init: seeded + DEAD_SHARE }, async (page) => {
    const out = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      localDirHandle = null;
      window.__downloaded = [];
      downloadBytes = (b, n) => { window.__downloaded.push(n); };
      const r = await saveFormFile(new Uint8Array(1), 'MiscUpdate_Alpha.pdf');
      return { where: r.where, note: r.note, downloaded: window.__downloaded.slice() };
    });
    t.eq(out.downloaded.join(','), 'MiscUpdate_Alpha.pdf', 'a file is never simply lost');
    t.eq(out.where, 'Downloads', 'it says Downloads when that is where it went');
    t.soft(/Post Settings/.test(out.note),
      'and points at the setting that would have put it somewhere better', out.note);
  });

  // A local folder that has itself gone -- deleted, or on a drive nobody plugged in.
  await withApp(base, { init: seeded + DEAD_SHARE }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      localDirHandle = { name: 'Gone', queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        getFileHandle: async () => { throw new Error('no such folder'); } };
      window.__downloaded = [];
      downloadBytes = (b, n) => { window.__downloaded.push(n); };
      const r = await saveFormFile(new Uint8Array(1), 'MiscUpdate_Alpha.pdf');
      return { where: r.where, downloaded: window.__downloaded.slice() };
    });
    t.eq(out.where, 'Downloads',
      'a local folder that has gone falls through to Downloads rather than throwing');
    t.eq(out.downloaded.length, 1, 'and the file still gets out');
    t.soft(pageErrors.length === 0, 'with nothing thrown at the deputy', pageErrors[0]);
  });

  // The share working: the file goes there AND a copy goes to the local folder, at the same
  // time ("save locally the same time it saves on the share drive").
  await withApp(base, { init: seeded + DEAD_SHARE }, async (page) => {
    const out = await page.evaluate(async () => {
      const written = [];
      const dir = { name: 'Deputy APP', queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        getFileHandle: async (n) => ({ name: n,
          createWritable: async () => ({ write: async () => { written.push(n); }, close: async () => {} }) }) };
      handoffDirHandle = dir; doneDirHandle = null; outDirHandle = null;
      window.__localWrites = [];
      localDirHandle = window.__localDir;
      const r = await saveFormFile(new Uint8Array(1), 'MiscUpdate_Alpha.pdf');
      const noLocal = (localDirHandle = null, await saveFormFile(new Uint8Array(1), 'B.pdf'));
      localDirHandle = { name: 'Broken', queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        getFileHandle: async () => { throw new Error('disk full'); } };
      const bad = await saveFormFile(new Uint8Array(1), 'C.pdf');
      return { where: r.where, note: r.note, written, local: window.__localWrites,
               noLocalNote: noLocal.note, badWhere: bad.where, badNote: bad.note };
    });
    t.eq(out.written.join(','), 'MiscUpdate_Alpha.pdf,B.pdf,C.pdf', 'the share still gets the file');
    t.eq(out.where, 'Deputy APP', 'and the deputy is still told the share');
    t.eq(out.local.join(','), 'MiscUpdate_Alpha.pdf', 'and the local folder gets a copy at the same time');
    t.ok(/also saved on this computer \(PostMonitorLocal\)/.test(out.note), 'and is told so', out.note);
    t.ok(/No local folder is set/.test(out.noLocalNote), 'with no local folder set the deputy is told there is no copy', out.noLocalNote);
    t.ok(out.badWhere === 'Deputy APP' && /copy for this computer.*could not be saved/.test(out.badNote),
      'a local folder that will not take the copy never hides the share save, it just says so', out.badNote);
  });

  // ---- The three sheets, on paper ------------------------------------------------------------
  const printed = (page, fn) => page.evaluate(async (f) => {
    window.__printed = 0;
    window.print = () => { window.__printed++; };
    await window[f]();   // a print asks "Did it print?" before its log line (spec 65)
    return { html: document.getElementById('printSheet').innerHTML,
             printed: window.__printed,
             orient: (document.getElementById('printOrient') || {}).textContent || '',
             events: log.filter((e) => e.type === 'event').map((e) => e.text) };
  }, fn);

  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      recRoundLog['1A'] = { timeOut: '0910', timeIn: '1005', reason: '' };
      recRoundLog['1B'] = { timeOut: '', timeIn: '', reason: 'Refused' };
    });
    const rec = await printed(page, 'printRecSheet');

    t.eq(rec.printed, 1, 'the rec sheet goes to the printer');
    t.soft(/RECREATION ACCOUNTABILITY/.test(rec.html),
      'headed the way the paper sheet is headed', rec.html.slice(0, 200));
    t.soft(/HOUSING UNIT E5/.test(rec.html), 'with the unit on it');
    t.soft(/ALPHA, ANDREW/.test(rec.html) && /0910/.test(rec.html) && /1005/.test(rec.html),
      'carrying the times actually recorded, not blanks');
    t.soft(/Refused/.test(rec.html), 'and the remark against the man who refused');
    t.soft(/Time Out/i.test(rec.html) && /Time In/i.test(rec.html),
      'under the columns the sheet has always had');
    t.soft(/ps-grid/.test(rec.html),
      'boxed rather than a plain list -- it gets written on by hand');
    t.soft(/portrait/.test(rec.orient), 'printed portrait', rec.orient);
    t.soft(/REC SHEET PRINTED/.test(rec.events.join('|')),
      'and the log records that it was', rec.events.slice(-1)[0]);
  });

  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      offlineCells = [{ cell: '1C', status: 'MAINTENANCE', archibus: '55512' }];
      lockdowns['2A'] = { name: 'CHARLIE, MARCUS' };
    });
    const fb = await printed(page, 'printFloorboard');

    t.eq(fb.printed, 1, 'the floorboard goes to the printer');
    t.soft(/landscape/.test(fb.orient),
      'printed landscape -- four pods across will not fit portrait', fb.orient);
    t.soft(/ALPHA, ANDREW/.test(fb.html) && /0093341/.test(fb.html),
      'with the name and the SO number in their own boxes');
    t.soft(/\(SP\)/.test(fb.html), 'tags written onto the name the way the board writes them');
    t.soft(/\(LOCKDOWN\)/.test(fb.html),
      'including a lockdown, which is the first thing the next shift needs');
    t.soft(/CLOSED Archibus # 55512/.test(fb.html),
      'and a closed cell says closed, with its work-order number');
    t.soft(/shut/.test(fb.html),
      'marked with ink a mono printer has rather than a colour it does not');
    t.soft(/3 on the unit/.test(fb.html),
      'the count is on it, and the closed cell is not in it', fb.html.slice(-300));
  });

  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      movementLog = [{ cell: '1A', name: 'ALPHA, ANDREW', destination: 'CPD - Blood Draw',
                       remarks: 'N/C 28', timeOut: '1315', timeIn: '' }];
    });
    const mv = await printed(page, 'printMovementSheet');

    t.eq(mv.printed, 1, 'the movement sheet goes to the printer');
    t.soft(/INMATE MOVEMENT SHEET/.test(mv.html), 'headed as the movement sheet');
    t.soft(/CPD - Blood Draw/.test(mv.html), 'with the movement already recorded on it');
    t.soft(/Count on:/.test(mv.html) && /Count off:/.test(mv.html),
      'and the counts the sheet asks for');
    // 25 lines, most of them empty on purpose: movement carries on after it is printed.
    const rows = (mv.html.match(/<tr>/g) || []).length;
    t.soft(rows >= 26, 'with the blank lines the paper sheet has, to be written on', String(rows));
  });

  // An empty roster is a thing that happens at 0545 before the import. It must say so rather
  // than printing a sheet with nothing on it and no explanation.
  await withApp(base, { init: seeded }, async (page) => {
    const empty = await printed(page, 'printRecSheet');
    t.soft(/Roster is empty/.test(empty.html),
      'an empty roster says so on the sheet', empty.html.slice(0, 200));
  });

  // ---- There is a way to reach all of it -------------------------------------------------------
  await withApp(base, { init: seeded }, async (page) => {
    const ui = await page.evaluate(() => {
      const btn = (fn) => {
        const b = document.querySelector(`[onclick*="${fn}"]`);
        return b ? { text: b.textContent.trim(), title: b.getAttribute('title') || '' } : null;
      };
      return {
        rec: btn('printRecSheet'), fb: btn('printFloorboard'), mv: btn('printMovementSheet'),
        setLocal: btn('linkLocalFolder'),
        row: !!document.getElementById('localRow'),
        caption: (document.getElementById('localCaption') || {}).textContent || '',
      };
    });
    for (const [k, what] of [['rec', 'the rec sheet'], ['fb', 'the floorboard'],
                             ['mv', 'the movement sheet']]) {
      t.soft(ui[k], `there is a button to print ${what}`, k + ' has no button');
    }
    t.soft(ui.setLocal, 'and one to set the local folder');
    t.soft(ui.row, 'with a row in Post Settings for it');
    t.soft(/on this computer/i.test(ui.caption),
      'that says it has to be a folder on this machine, not the share', ui.caption);
    t.soft(/thumb drive/i.test(ui.caption),
      'and why you would want one', ui.caption);
  });
};
