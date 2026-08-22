'use strict';
// "I wish everything needed would go into one folder and the master schedule wouldn't need to
// relink -- it knows everything is together in that folder."
//
// Most of that is possible. A directory handle carries its own permission and a file taken out of
// it inherits that permission, so one folder granted once covers the shared schedule and the
// leave book together. What it cannot do is remove the morning press: a browser will not hand a
// page a file off the disk without somebody clicking, and that rule is why this app is allowed on
// a locked-down machine at all.
//
// The part that has to hold under test is what the folder does with what it finds. A folder is
// somebody's real working directory -- it will have a backup in it, last quarter's spreadsheet,
// a stray export. Adopting the wrong .json as the shared schedule and then writing over it is the
// failure that would cost a company its roster, so a candidate is only accepted if it reads as a
// master, and creating one is only ever offered when there is genuinely nothing there.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
});

// A stand-in directory. Files are plain strings, so a spec can put whatever mess it likes in it.
const fakeFolder = (files) => `
  window.__files = ${JSON.stringify(files)};
  window.__created = [];
  window.__grant = 'granted';
  window.__queryGrant = 'granted';
  window.__folderGranted = false;
  window.__asked = 0;
  window.__childAsked = 0;
  window.__makeEntry = function (name) {
    return {
      kind: 'file', name,
      getFile: async () => ({ name, lastModified: 1000,
        text: async () => window.__files[name],
        arrayBuffer: async () => new TextEncoder().encode(window.__files[name]).buffer }),
      /* This is the behaviour the whole feature rests on: a handle taken out of a granted
         folder is already granted, and does not prompt on its own. */
      queryPermission: async () => (window.__folderGranted ? 'granted' : window.__queryGrant),
      requestPermission: async () => { window.__childAsked++; return window.__grant; },
      createWritable: async () => ({
        write: async (t) => { window.__files[name] = t; },
        close: async () => {},
      }),
    };
  };
  window.__folder = {
    name: 'Shared Schedule',
    queryPermission: async () => (window.__folderGranted ? 'granted' : window.__queryGrant),
    requestPermission: async () => {
      window.__asked++;
      if (window.__grant === 'granted') window.__folderGranted = true;
      return window.__grant;
    },
    entries: async function* () {
      for (const n of Object.keys(window.__files)) yield [n, window.__makeEntry(n)];
    },
    getFileHandle: async (n, opts) => {
      if (!(n in window.__files)) {
        if (!opts || !opts.create) {
          const e = new Error('not found'); e.name = 'NotFoundError'; throw e;
        }
        window.__files[n] = ''; window.__created.push(n);
      }
      return window.__makeEntry(n);
    },
  };
  /* A real handle can be put in IndexedDB; one made of closures cannot. Keeping them in a map
     tests the same wiring without asking the browser to clone a function.

     Installed by a call rather than at init, because the app's own declarations are hoisted and
     assigned when its script runs -- which is after this one -- and would replace anything set
     here first. */
  window.__handles = {};
  window.__installFolder = function () {
    window.showDirectoryPicker = async () => window.__folder;
    window.saveFileHandle = async (k, h) => { window.__handles[k] = h; };
    window.getFileHandle = async (k) => window.__handles[k] || null;
  };
`;

const answerAll = `
  setInterval(() => {
    const ov = document.getElementById('modalOverlay');
    if (!ov || !ov.classList.contains('open')) return;
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    if (bs.length) bs[bs.length - 1].click();
  }, 40);
`;

const master = (rev, name) => JSON.stringify({
  revision: rev, lastModified: new Date().toISOString(),
  state: { schemaVersion: 3, build: 'Build 2026-01-01.1.00',
    shifts: [{ id: 's1', name: 'A Company' }],
    deputies: [{ id: 'd1', name: name, shiftId: 's1', active: true, groupId: '', slot: 1 }],
    posts: [], groups: [], leave: [], otLog: [], nameAliases: {},
    supervisorSpots: [], days: {}, callInReasons: [] },
});

exports.name = 'one folder holds the schedule and the leave book, and does not adopt the wrong file';

exports.run = async (base, t) => {
  // ---- the shared schedule is found among the clutter ------------------------------------------
  await withApp(base, {
    init: roster + fakeFolder({
      'notes.json': '{"just":"a file somebody left"}',
      'schedule-master.json': master(7, 'FOUND BY NAME'),
      'backup-2026-08-01.json': master(2, 'AN OLD BACKUP'),
    }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      await linkScheduleFolder();
      return { who: state.deputies.map((d) => d.name), rev: currentRevision,
               status: syncStatus, created: window.__created };
    });

    t.soft(out.who.includes('FOUND BY NAME'),
      'the schedule named schedule-master.json is the one taken', JSON.stringify(out.who));
    t.soft(!out.who.includes('AN OLD BACKUP'),
      'not a backup sitting beside it that would also have parsed', JSON.stringify(out.who));
    t.softEq(out.rev, 7, 'and it comes in at the revision the file is on');
    t.soft(/Connected/i.test(out.status), 'connected off one folder press', out.status);
    t.softEq(out.created.length, 0, 'nothing was created, because something was already there',
      JSON.stringify(out.created));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a folder with a master under some other name --------------------------------------------
  // Supervisors name files whatever they name them. A .json that reads as a schedule is the
  // schedule; a .json that does not is left alone rather than being overwritten.
  await withApp(base, {
    init: roster + fakeFolder({
      'readme.json': '{"nothing":"to do with us"}',
      'A Co schedule.json': master(3, 'FOUND BY SHAPE'),
    }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      await linkScheduleFolder();
      return { who: state.deputies.map((d) => d.name), created: window.__created,
               untouched: window.__files['readme.json'] };
    });
    t.soft(out.who.includes('FOUND BY SHAPE'),
      'a master under another name is still recognised', JSON.stringify(out.who));
    t.softEq(out.untouched, '{"nothing":"to do with us"}',
      'and the file that is not a schedule is not written over');
    t.softEq(out.created.length, 0, 'nothing was created');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- an empty folder is where a master gets made ---------------------------------------------
  // This replaces the old dance: export a backup, find it in Downloads, move it, rename it, link
  // it. Five chances to leave the master somewhere nobody else can see.
  await withApp(base, {
    init: roster + fakeFolder({}) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      await linkScheduleFolder();
      const written = window.__files['schedule-master.json'] || '';
      let parsed = null;
      try { parsed = JSON.parse(written); } catch (e) { /* reported below */ }
      return { created: window.__created, rev: parsed && parsed.revision,
               who: parsed && parsed.state.deputies.map((d) => d.name),
               status: syncStatus };
    });

    t.soft(out.created.includes('schedule-master.json'),
      'a shared schedule is created in the folder', JSON.stringify(out.created));
    t.softEq(out.rev, 1, 'starting at revision 1');
    t.soft(out.who && out.who.includes('ALPHA'),
      'holding what was on this computer, so nothing is lost setting it up',
      JSON.stringify(out.who));
    t.soft(/Connected/i.test(out.status), 'and this computer is connected to it', out.status);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- one grant, both things ------------------------------------------------------------------
  // The point of the whole feature: a reconnect asks the folder once, and the schedule comes back
  // without the leave book needing its own separate Allow a moment later.
  await withApp(base, {
    init: roster + fakeFolder({ 'schedule-master.json': master(5, 'AFTER RECONNECT') }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      await linkScheduleFolder();
      // Overnight the browser drops the grant, but the handles are still in IndexedDB. This is
      // the morning: one Allow, and both linked things come back.
      window.__asked = 0; window.__childAsked = 0;
      window.__folderGranted = false; window.__queryGrant = 'prompt';
      const res = await useScheduleFolder(true);
      return { ok: res.ok, asked: window.__asked, childAsked: window.__childAsked,
               who: state.deputies.map((d) => d.name) };
    });
    t.soft(out.ok, 'the folder brings the schedule back on its own');
    t.softEq(out.asked, 1, 'the folder is asked exactly once', String(out.asked));
    t.softEq(out.childAsked, 0,
      'and the schedule file inside it is not asked for separately -- that is the whole point',
      String(out.childAsked));
    t.soft(out.who.includes('AFTER RECONNECT'), 'and the schedule is the shared one',
      JSON.stringify(out.who));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- permission refused leaves everything alone ----------------------------------------------
  await withApp(base, {
    init: roster + fakeFolder({ 'schedule-master.json': master(5, 'SHOULD NOT ARRIVE') }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      await linkScheduleFolder();
      window.__grant = 'denied';
      window.__folderGranted = false; window.__queryGrant = 'prompt';
      const res = await useScheduleFolder(true);
      return { ok: res.ok, why: res.why, stillHere: state.deputies.length };
    });
    t.soft(!out.ok, 'a refused folder is not treated as connected');
    t.softEq(out.why, 'permission', 'and the reason is the permission, not a missing file');
    t.soft(out.stillHere > 0, 'the schedule on this computer is left as it was');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- the first supervisor has nothing to connect to ------------------------------------------
  // The one that was actually broken. The setup check's "Set up sharing" opened a file picker, and
  // for the first supervisor there is no file: a dialog asking them to choose something that does
  // not exist, with nothing in it able to create one. The only route that can create a shared
  // schedule was a separate button further down the page that nothing pointed at.
  await withApp(base, { init: roster + fakeFolder({}) + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const row = setupChecks().find((c) => /on its own/i.test(c.title));
      showTab('settings');
      renderAll();
      const card = document.getElementById('pane-settings').textContent.replace(/\s+/g, ' ');
      return { action: row && row.action, detail: row && row.detail, card };
    });

    t.softEq(out.action, 'linkScheduleFolder()',
      'the setup check offers the route that can create one', String(out.action));
    t.soft(/makes one|make one/i.test(out.detail),
      'and says so, so a first-timer knows there is nothing to find first', out.detail);
    t.soft(/offers to make one/i.test(out.card),
      'the Settings card says it too, for somebody who never opens the check',
      out.card.slice(0, 200));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- what a file IS, not what it is called ----------------------------------------------------
  // A real shared folder is not a tidy set of four well-named files. It has last quarter's
  // realignment, a seniority list somebody dropped in, the leave book, and a couple of spreadsheets
  // that have nothing to do with any of it -- and the names tell you very little, because everybody
  // names things differently.
  //
  // So each file is opened and classified by what parses out of it. The one that matters most is
  // the last group: a sheet that reads as none of the three is LEFT ALONE and reported, never
  // guessed at. Reading a random spreadsheet as a realignment would replace a company's days-off
  // groups, which is the layer everything else is built on.
  await withApp(base, {
    init: roster + fakeFolder({
      // Comma-separated, because a .csv is read as commas -- a tabbed grid in a .csv file is
      // a different thing and would not parse as anything.
      'Q3 columns.csv': ',M/T,T/W,W/R,R/F,F/S,S/S,S/M\n'
        + '1,ALPHA,BRAVO,CHARLIE,DELTA,ECHO,FOXTROT,GOLF\n'
        + '2,HOTEL,INDIA,JULIET,KILO,LIMA,MIKE,NOVEMBER\n',
      'the list.csv': 'JAK A CO. SENIORITY LIST\n'
        + '1,CHRISTIE,MICHAEL,725,DEPUTY 2 POTC\n'
        + '2,HARGER,JAMES,1444,DEPUTY 2 POTC\n'
        + '3,MATNEY,JAZMINE,1790,DEPUTY 1 NON POTC\n',
      'phone extensions.csv': 'Name,Extension\nFront desk,4410\nKitchen,4415\n',
      'schedule-master.json': master(4, 'ALREADY SHARED'),
    }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      const found = await folderContents(window.__folder, true);
      const names = (list) => list.map((x) => x.name).sort();
      return { alignments: names(found.alignments), seniority: names(found.seniority),
               other: names(found.otherSheets), json: names(found.json) };
    });

    t.softEq(out.alignments.join(), 'Q3 columns.csv',
      'a days-off grid is a realignment whatever it is called', JSON.stringify(out));
    t.softEq(out.seniority.join(), 'the list.csv',
      'and a numbered list of names is a seniority list', JSON.stringify(out));
    t.softEq(out.other.join(), 'phone extensions.csv',
      'a spreadsheet that is none of those is left in the "other" pile, not guessed at',
      JSON.stringify(out));
    t.softEq(out.json.join(), 'schedule-master.json', 'and the schedule is still found');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a reconnect reads no spreadsheets at all --------------------------------------------------
  // The classification opens every office file in the folder. That is fine once, during setup, and
  // completely wrong every morning: the real leave book is 5,175 rows, and a reconnect that unzips
  // and parses it before showing anybody a board is a reconnect nobody presses twice.
  await withApp(base, {
    init: roster + fakeFolder({
      'Q3 columns.csv': ',M/T,T/W\n1,ALPHA,BRAVO\n2,HOTEL,INDIA\n',
      'schedule-master.json': master(6, 'STILL SHARED'),
    }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installFolder();
      const found = await folderContents(window.__folder, false);
      return { alignments: found.alignments.length, other: found.otherSheets.length,
               books: found.books.length, json: found.json.length };
    });
    t.softEq(out.alignments + out.other + out.books, 0,
      'without the setup flag nothing is opened or classified', JSON.stringify(out));
    t.softEq(out.json, 1, 'but the schedule is still found, which is all a reconnect needs');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- the folder names itself -------------------------------------------------------------------
  // Three messages send somebody to go and fetch a file: the copy-is-out-of-date refusal, the
  // newer-copy notice, and the Help panel. All three used to say "the Schedule App folder" because
  // that is what it was called the week they were written.
  //
  // Whether the app sits in its own folder or in with the schedule is the office's decision. A
  // message naming a folder that does not exist is worse than a vague one -- it sends somebody
  // looking for the wrong thing at the moment they are already stuck -- so the app repeats
  // whatever the folder was actually called when it was linked.
  await withApp(base, {
    init: roster + fakeFolder({ 'schedule-master.json': master(2, 'SHARED') }) + answerAll,
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      const before = scheduleFolderName();
      window.__installFolder();
      window.__folder.name = 'Shared Schedule';
      await linkScheduleFolder();

      showHelp();
      await new Promise((r) => setTimeout(r, 60));
      const help = document.getElementById('modalBody').textContent.replace(/\s+/g, ' ');
      closeModal(null);

      masterWrittenByNewer = 'Build 2099-01-01.99.99';
      renderAll();
      const banner = document.getElementById('newerCopyBanner');
      return { before, after: scheduleFolderName(), help,
               banner: banner ? banner.textContent.replace(/\s+/g, ' ') : '' };
    });

    t.softEq(out.before, 'the shared schedule folder',
      'before anything is linked it says something true rather than a name it invented');
    t.softEq(out.after, 'Shared Schedule', 'and afterwards it knows what the folder is called');
    t.soft(out.help.indexOf('Shared Schedule') >= 0,
      'Help sends them to the folder that exists', out.help.slice(0, 200));
    t.soft(out.banner.indexOf('Shared Schedule') >= 0,
      'and so does the notice about a newer copy', out.banner.slice(0, 200));
    t.soft(!/Schedule App folder/.test(out.help + out.banner),
      'with no trace of the folder name that was hardcoded');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
