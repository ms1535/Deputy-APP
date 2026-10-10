'use strict';
// "I'd really like to figure out a way for the program to use my ViaPath account to pull up
//  the video visits for the day." Then: "it's on the drive, I keep it there so everyone can
//  see it" -- G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits - Deputies.
//
// The app never logs into ViaPath. It reads the report somebody saved into the Housing - Diet -
// Visits - Deputies folder inside the Deputy APP folder it already holds: when the folder is linked, on the
// button, and once an hour (visits are booked 24 hours ahead, so more often was too much). It takes the newest PDF with visits dated today, so tomorrow's
// report saved the night before doesn't push today's out, and it adds only new confirmation
// numbers. A quiet check never raises the browser's Allow box and never puts up a message.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

// Builds a Visitation Activity Report-shaped PDF in the page with pdf-lib, one line per visit,
// in the order the real report's text comes out.
const MAKE_REPORT = async (rows) => {
  ensurePdfLib();
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  page.drawText('Visitation Activity Report', { x: 40, y: 760, size: 12, font });
  rows.forEach((r, i) => page.drawText(
    `Confirmation #: ${r.conf} Status: ${r.status || 'Confirmed'} ${r.id} ${r.name} ${r.date} ${r.time} ${r.house}`,
    { x: 20, y: 730 - i * 20, size: 8, font }));
  return await doc.save();
};

const SETUP = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  (${FAKE_SHARE.toString()})();`;

exports.name = "today's video visits load from the drive";

exports.run = async (base, t) => {
  await withApp(base, { init: SETUP }, async (page, pageErrors) => {
    await page.evaluate(() => {
      currentRoster = [{ id: '0200608', cell: '2C', name: 'WILKERSON, DAMONE', tags: [] },
                       { id: '0200700', cell: '3A', name: 'ADAMS, AL', tags: [] }];
      saveRosterData();
      window.__said = [];
      appAlert = async (m) => { window.__said.push(String(m)); };
      window.__allowAsked = 0;
      window.__share.requestPermission = async () => { window.__allowAsked++; return 'granted'; };
    });

    // A visits folder whose files a spec can drop in, with real File objects so lastModified
    // and arrayBuffer behave as they do on the share.
    await page.evaluate(() => {
      const files = {};
      const dir = {
        name: 'Housing - Diet - Visits - Deputies', kind: 'directory',
        entries: async function* () {
          for (const n of Object.keys(files)) yield [n, { kind: 'file', name: n, getFile: async () => files[n] }];
        },
      };
      window.__visitFiles = files;
      window.__share.__dirs['Housing - Diet - Visits - Deputies'] = dir;
      window.__put = (name, bytes, ageMs) => {
        files[name] = new File([bytes], name, { type: 'application/pdf', lastModified: Date.now() - (ageMs || 0) });
      };
    });

    const mk = MAKE_REPORT.toString();
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }));
    const tomorrow = await page.evaluate(() => new Date(Date.now() + 86400000).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }));

    // Today's report, saved an hour ago; tomorrow's, saved just now.
    await page.evaluate(async ({ mk, today, tomorrow }) => {
      const make = eval('(' + mk + ')');
      __put('VisitationActivityReport (1).pdf', await make([
        { conf: '494552', id: '0200608', name: 'Wilkerson, Damone', date: today, time: '08:00-08:20 PM', house: 'JK-2-E5-02-C' },
        { conf: '494553', id: '0200700', name: 'Adams, Al', date: today, time: '10:00-10:20 AM', house: 'JK-2-E5-03-A' },
      ]), 3600000);
      __put('VisitationActivityReport (2).pdf', await make([
        { conf: '500001', id: '0200700', name: 'Adams, Al', date: tomorrow, time: '09:00-09:20 AM', house: 'JK-2-E5-03-A' },
      ]), 0);
    }, { mk, today, tomorrow });

    // ---- Linking the folder loads it, quietly --------------------------------------------
    await linkFakeShare(page);
    await page.waitForFunction(() => visits.length > 0, null, { timeout: 8000 }).catch(() => {});
    let r = await page.evaluate(() => ({
      visits: visits.map((v) => v.conf + ' ' + v.name + ' ' + v.time),
      said: window.__said.slice(),
      note: document.getElementById('visitDriveNote').textContent,
      logged: log.filter((e) => /VIDEO VISIT SCHEDULE IMPORTED: 2 visits from the drive/.test(e.text || '')).length,
      allow: window.__allowAsked,
    }));
    t.eq(JSON.stringify(r.visits), JSON.stringify(['494553 ADAMS, AL (3A) 10:00', '494552 WILKERSON, DAMONE (2C) 20:00']),
      "linking the folder loads today's visits, in time order, with the roster's names and cells");
    t.ok(/\(1\)\.pdf/.test(r.note) && /checked \d\d:\d\d/.test(r.note),
      "it used today's report, not tomorrow's saved after it, and says which file and when", r.note);
    t.eq(r.said.length, 0, 'the automatic load puts up no message', r.said.join(' | '));
    t.eq(r.logged, 1, 'the log says the schedule came from the drive');
    t.eq(r.allow, 0, 'and it never raised the Allow box');

    // ---- Same files, checked again: nothing re-read, nothing doubled ----------------------
    r = await page.evaluate(async () => {
      const before = visits.length;
      await checkVisitFolder({ quiet: true });
      return { before, after: visits.length };
    });
    t.eq(r.after, r.before, 'checking again with nothing new adds nothing');

    // ---- A later report with one more visit: only the new one comes in -------------------
    r = await page.evaluate(async ({ mk, today }) => {
      const make = eval('(' + mk + ')');
      __put('VisitationActivityReport (3).pdf', await make([
        { conf: '494552', id: '0200608', name: 'Wilkerson, Damone', date: today, time: '08:00-08:20 PM', house: 'JK-2-E5-02-C' },
        { conf: '494553', id: '0200700', name: 'Adams, Al', date: today, time: '10:00-10:20 AM', house: 'JK-2-E5-03-A' },
        { conf: '494560', id: '0200608', name: 'Wilkerson, Damone', date: today, time: '02:00-02:20 PM', house: 'JK-2-E5-02-C' },
      ]), 0);
      await checkVisitFolder({ quiet: true });
      return { n: visits.length, confs: visits.map((v) => v.conf).sort(), note: document.getElementById('visitDriveNote').textContent };
    }, { mk, today });
    t.eq(JSON.stringify(r.confs), JSON.stringify(['494552', '494553', '494560']), 'a report saved mid-shift adds only the new visit');
    t.ok(/\(3\)\.pdf/.test(r.note) && /1 added/.test(r.note), 'and the line under the button says so', r.note);

    // ---- The button says what it did -----------------------------------------------------
    r = await page.evaluate(async () => {
      window.__said = [];
      await checkVisitFolder({ quiet: false });
      return window.__said.join(' | ');
    });
    t.ok(/0 visits added/.test(r) && /already on the list/.test(r), 'the button reads it and says what it found', r);

    // ---- Nothing for today ----------------------------------------------------------------
    r = await page.evaluate(async () => {
      for (const k of Object.keys(__visitFiles)) delete __visitFiles[k];
      window.__said = [];
      await checkVisitFolder({ quiet: false });
      return window.__said.join(' | ');
    });
    t.ok(/No Visitation Activity Report with visits for today/.test(r) && /ViaPath/.test(r)
      && /Housing - Diet - Visits - Deputies/.test(r),
      'no report for today: the button says where to save it', r);

    // ---- A report for today with nobody booked: "Report loaded, no visits today" -------------
    // What ViaPath printed on 2026-09-26: the title, the date range, the housing, "None Found".
    r = await page.evaluate(async ({ today, tomorrow }) => {
      ensurePdfLib();
      const empty = async (range) => {
        const doc = await PDFLib.PDFDocument.create();
        const pg = doc.addPage([612, 792]);
        const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        pg.drawText('Visitation Activity Report', { x: 200, y: 750, size: 12, font });
        pg.drawText(range, { x: 230, y: 736, size: 8, font });
        pg.drawText('Housing(s): JK-2-E5-01, JK-2-E5-02', { x: 20, y: 700, size: 8, font });
        pg.drawText('None Found', { x: 20, y: 680, size: 10, font });
        pg.drawText('Confirmation #: Status: Visitation Time:', { x: 20, y: 660, size: 8, font });
        return await doc.save();
      };
      for (const k of Object.keys(__visitFiles)) delete __visitFiles[k];
      const before = visits.length;
      __put('Visits_today.pdf', await empty(`${today} - ${today}`), 60000);
      __put('Visits_tomorrow.pdf', await empty(`${tomorrow} - ${tomorrow}`), 0);
      window.__said = [];
      await checkVisitFolder({ quiet: true });
      const quietNote = document.getElementById('visitDriveNote').textContent;
      const quietSaid = window.__said.length;
      await checkVisitFolder({ quiet: false });
      return { quietNote, quietSaid, said: window.__said.join(' | '), added: visits.length - before };
    }, { today, tomorrow });
    t.ok(/Report loaded: Visits_today\.pdf/.test(r.quietNote) && /no visits today/.test(r.quietNote),
      "today's report with nobody on it: the line says the report is loaded and there are no visits", r.quietNote);
    t.ok(!/No report for today/.test(r.quietNote), 'and it no longer reads as a missing report');
    t.eq(r.quietSaid, 0, 'the automatic look still puts up no message');
    t.ok(/Report loaded \(Visits_today\.pdf\): no visits scheduled for today/.test(r.said),
      "the button says the same; tomorrow's empty report saved after it does not count", r.said);
    t.eq(r.added, 0, 'and nothing is added');

    t.ok(await page.evaluate(() => !!document.getElementById('visitDriveBtn')), 'the button is in the Video Visits tracker');
    t.eq(await page.evaluate(() => VISIT_SCAN_MS), 3600000, 'it looks once an hour, not every ten minutes');
    // Opened off the share, the page's origin is "null" and pdf.js wrapped its worker in an
    // importScripts() the browser refused -- the red error bar on opening the new build. The app
    // now starts the worker itself and hands pdf.js the port.
    t.ok(await page.evaluate(() => pdfjsLib.GlobalWorkerOptions.workerPort instanceof Worker),
      'the PDF reader runs on a worker the app started, so a page opened as a file reads PDFs with no error');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });

  // ---- No visits folder: the button says so, a quiet check says nothing -----------------------
  await withApp(base, { init: SETUP }, async (page) => {
    await linkFakeShare(page);
    const r = await page.evaluate(async () => {
      const said = [];
      appAlert = async (m) => { said.push(String(m)); };
      await checkVisitFolder({ quiet: true });
      const quietSaid = said.length;
      await checkVisitFolder({ quiet: false });
      return { quietSaid, said: said.join(' | ') };
    });
    t.eq(r.quietSaid, 0, 'no visits folder: the automatic check says nothing');
    t.ok(/Housing - Diet - Visits - Deputies/.test(r.said), 'and the button says which folder it looks for', r.said);
  });
};
