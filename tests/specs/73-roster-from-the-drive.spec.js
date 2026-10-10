'use strict';
// "IMACS is set with task scheduler to open on login, once it loads up it can run, then after it
//  gets the roster it would be nice if post monitor would open and have it loaded before the
//  shift starts." And: "don't change the app so much -- if someone besides me decides to use it,
//  their computer won't have the scripts running."
//
// tools/imacs-roster saves the Pod Worksheet as Deputy APP\Housing - Diet - Visits - Deputies\
// Housing_YYYY-MM-DD.pdf. The app loads today's one into the roster when it opens -- once,
// through the same import as Upload PDF Roster, with no message box. Without that file nothing
// is different: no message, the upload works as it did. A file already loaded is not loaded
// again over the corrections made since; only a newer save of today's file is.
//
// The names are invented.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

const MAKE_WORKSHEET = async (lines) => {
  ensurePdfLib();
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  lines.forEach((l, i) => page.drawText(l, { x: 20, y: 760 - i * 16, size: 8, font }));
  return await doc.save();
};

const MORNING = [
  'Cell: Last Name: First Name: MI: Booking #: SO #: Current Loc: Bin#: Custody Level:',
  '01-A ALPHA ANDREW W 0003428 20260519028 VFEL IN-CELL 0306 5-Medium',
  '01-B BRAVO BRENDAN W 0039195 20260727047 FEL IN-CELL 0564 3-High',
  '01-C',
  '02-A CHARLIE MARCUS D 0192847 20260726011 FEL IN-CELL 0684 4-Medium',
];

const SETUP = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  (${FAKE_SHARE.toString()})();`;

exports.name = "today's roster loads from the drive, once, and only if it is there";

exports.run = async (base, t) => {
  await withApp(base, { init: SETUP }, async (page, pageErrors) => {
    await page.evaluate(() => {
      currentRoster = [{ id: '0999999', cell: '3A', name: 'YESTERDAY, OLD', tags: [] }];
      saveRosterData();
      window.__said = [];
      appAlert = async (m) => { window.__said.push(String(m)); };
      window.__allowAsked = 0;
      window.__share.requestPermission = async () => { window.__allowAsked++; return 'granted'; };
      const files = {};
      window.__share.__dirs['Housing - Diet - Visits - Deputies'] = {
        name: 'Housing - Diet - Visits - Deputies', kind: 'directory',
        entries: async function* () {
          for (const n of Object.keys(files)) yield [n, { kind: 'file', name: n, getFile: async () => files[n] }];
        },
      };
      window.__files = files;
      window.__put = (name, bytes, ageMs) => {
        files[name] = new File([bytes], name, { type: 'application/pdf', lastModified: Date.now() - (ageMs || 0) });
      };
      const d = (off) => { const x = new Date(Date.now() + off); return 'Housing_' + x.getFullYear() + '-'
        + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') + '.pdf'; };
      window.__today = d(0);
      window.__yesterday = d(-86400000);
    });
    const mk = MAKE_WORKSHEET.toString();

    // ---- Only yesterday's file: nothing happens ----------------------------------------------
    await page.evaluate(async ({ mk, lines }) => {
      const make = eval('(' + mk + ')');
      __put(__yesterday, await make(lines), 86400000);
    }, { mk, lines: MORNING });
    await linkFakeShare(page);
    await page.waitForTimeout(800);
    let r = await page.evaluate(async () => {
      await checkRosterFolder();
      return { roster: currentRoster.map((x) => x.cell + '|' + x.name), said: __said.slice(),
               note: document.getElementById('rosterDriveNote').textContent };
    });
    t.eq(JSON.stringify(r.roster), JSON.stringify(['3A|YESTERDAY, OLD']), "yesterday's file is not loaded -- the roster is left alone");
    t.eq(r.said.length, 0, 'and nothing is said', r.said.join(' | '));
    t.eq(r.note, '', 'and the line above the roster stays empty');

    // ---- Today's file: loaded into the roster, quietly ---------------------------------------
    r = await page.evaluate(async ({ mk, lines }) => {
      const make = eval('(' + mk + ')');
      __put(__today, await make(lines), 60000);
      await checkRosterFolder();
      return { roster: currentRoster.map((x) => x.cell + '|' + x.name + '|' + x.id), said: __said.slice(),
               note: document.getElementById('rosterDriveNote').textContent,
               empty: offlineCells.some((c) => c.cell === '1C' && c.status === 'EMPTY'), allow: __allowAsked };
    }, { mk, lines: MORNING });
    t.eq(JSON.stringify(r.roster), JSON.stringify(['1A|ALPHA, ANDREW|0003428', '1B|BRAVO, BRENDAN|0039195', '2A|CHARLIE, MARCUS|0192847']),
      "today's Pod Worksheet replaces the roster, read the same way as Upload PDF Roster");
    t.ok(r.empty, 'its empty bed goes to the availability tracker, as with the upload');
    t.eq(r.said.length, 0, 'no message box -- it happens before the deputy sits down', r.said.join(' | '));
    t.ok(r.note.indexOf(await page.evaluate(() => __today)) !== -1 && /pulled from IMACS at \d\d:\d\d/.test(r.note) && /3 inmates/.test(r.note),
      'the line above the roster says which file, when it was pulled, and how many', r.note);
    t.eq(r.allow, 0, 'it never raised the Allow box');

    // ---- A correction made since is not undone by the same file ------------------------------
    r = await page.evaluate(async () => {
      currentRoster = currentRoster.filter((x) => x.cell !== '2A');
      saveRosterData();
      await checkRosterFolder();
      return currentRoster.map((x) => x.cell);
    });
    t.eq(JSON.stringify(r), JSON.stringify(['1A', '1B']), 'the same file is not loaded again over a change made since');

    // ---- Reopening the app: still remembered -------------------------------------------------
    t.ok(await page.evaluate(() => /^Housing_.*@\d+$/.test(localStorage.getItem('jak_roster_drive_loaded') || '')),
      'what was loaded is kept, so reopening the app mid-shift does not load it again');

    // ---- Pulled again: a newer save of today's file does load --------------------------------
    r = await page.evaluate(async ({ mk, lines }) => {
      const make = eval('(' + mk + ')');
      __put(__today, await make(lines.concat(['02-B DELTA DAVID R 0027988 20260701099 MISD IN-CELL 0201 4-Medium'])), 0);
      await checkRosterFolder();
      return currentRoster.map((x) => x.cell);
    }, { mk, lines: MORNING });
    t.eq(JSON.stringify(r), JSON.stringify(['1A', '1B', '2A', '2B']), 'the roster pulled again later in the day loads');

    // ---- Something that is not a roster, under today's name: roster left alone --------------
    r = await page.evaluate(async ({ mk }) => {
      const make = eval('(' + mk + ')');
      __put(__today, await make(['Visitation Activity Report', 'None Found']), 0);
      await checkRosterFolder();
      return { cells: currentRoster.map((x) => x.cell), said: __said.length };
    }, { mk });
    t.eq(JSON.stringify(r.cells), JSON.stringify(['1A', '1B', '2A', '2B']), 'a file with no roster in it changes nothing');
    t.eq(r.said, 0, 'and still says nothing');

    // ---- The visits check leaves the roster file alone -----------------------------------------
    // It reads every recent PDF in the folder looking for today's visits, newest first -- and the
    // roster saved at sign-in is usually the newest. It was being read off the share on every open.
    r = await page.evaluate(async () => {
      const opened = [];
      for (const n of Object.keys(__files)) {
        const f = __files[n];
        const real = f.arrayBuffer.bind(f);
        f.arrayBuffer = () => { opened.push(n); return real(); };
      }
      visitFolderSeen = '';
      await checkVisitFolder({ quiet: true });
      return opened;
    });
    t.ok(!r.some((n) => /^Housing_/.test(n)), 'the visits check does not open the roster PDF', JSON.stringify(r));

    // ---- The upload by hand still says what it did -------------------------------------------
    r = await page.evaluate(async () => {
      document.getElementById('rosterPasteArea').value = '01-A ALPHA ANDREW W 0003428 20260519028 VFEL';
      await processPastedRoster();
      return __said.join(' | ');
    });
    t.ok(/Success! Imported 1 inmates/.test(r), 'Upload PDF Roster / paste works and speaks as before', r);

    t.eq(await page.evaluate(() => ROSTER_SCAN_MS), 600000,
      'an app left open from the last shift looks every ten minutes, so it has the roster by briefing');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });

  // ---- Browser has not been given Allow yet: it does not ask, and does nothing ----------------
  await withApp(base, { init: SETUP }, async (page) => {
    const r = await page.evaluate(async () => {
      let asked = 0;
      window.__share.queryPermission = async () => 'prompt';
      window.__share.requestPermission = async () => { asked++; return 'granted'; };
      window.__share.__dirs['Housing - Diet - Visits - Deputies'] = { name: 'Housing - Diet - Visits - Deputies', kind: 'directory',
        entries: async function* () {} };
      handoffDirHandle = window.__share;
      await resolveUnitSubfolders();
      await checkRosterFolder();
      return asked;
    });
    t.eq(r, 0, 'with no Allow given yet, the automatic look never raises the Allow box');
  });

  // ---- No folder linked at all (a coworker's PC): nothing happens ------------------------------
  await withApp(base, { init: SETUP }, async (page, pageErrors) => {
    const r = await page.evaluate(async () => {
      const said = [];
      appAlert = async (m) => { said.push(String(m)); };
      await checkRosterFolder();
      return said.length;
    });
    t.eq(r, 0, 'no folder linked: no message, nothing changes');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
