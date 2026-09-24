'use strict';
// Several supervisors, one shared master file. This is where a day's work goes missing, and none
// of it is exotic -- two people with the app open at once, or somebody moving the file into a
// different folder, is an ordinary morning.
//
// Two things have to hold, whatever goes wrong with the share:
//   * The master is never overwritten with a version that did not start from it.
//   * Whatever the supervisor has done is still on their computer afterwards. The banner has
//     always promised that; this spec is what makes the promise true.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
});

// A stand-in for the shared file, so the spec can move it, lock it, or let somebody else write
// to it without needing a real file picker.
const fakeMaster = (behaviour) => `
  window.__writes = 0;
  window.__fileText = null;
  window.__behaviour = ${JSON.stringify(behaviour)};
  window.__installMaster = function () {
    const handle = {
      // A read-only share still lets you read it. Only writing is refused.
      queryPermission: async (o) => (window.__behaviour === 'readonly'
        && o && o.mode === 'readwrite' ? 'denied' : 'granted'),
      requestPermission: async (o) => (window.__behaviour === 'readonly'
        && o && o.mode === 'readwrite' ? 'denied' : 'granted'),
      getFile: async () => {
        if (window.__behaviour === 'missing') {
          const e = new Error('A requested file could not be found'); e.name = 'NotFoundError'; throw e;
        }
        return { text: async () => window.__fileText };
      },
      createWritable: async () => ({
        write: async (t) => { window.__writes++; window.__fileText = t; },
        close: async () => {},
      }),
    };
    window.getFileHandle = async (k) => (k === 'masterSchedule' ? handle : null);
    window.saveFileHandle = async () => {};
  };
`;

// Answers whatever the app asks with its main button, so a spec never hangs on a dialog.
const answerAll = `
  setInterval(() => {
    const ov = document.getElementById('modalOverlay');
    if (!ov || !ov.classList.contains('open')) return;
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    if (bs.length) bs[bs.length - 1].click();
  }, 40);
`;

exports.name = 'the shared master is never overwritten, and the work is kept whatever happens to it';

exports.run = async (base, t) => {
  // ---- somebody else saved first ------------------------------------------------------------
  await withApp(base, { init: roster + fakeMaster('ok') + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installMaster();
      window.__fileText = JSON.stringify({ revision: 1, lastModified: new Date().toISOString(),
        state: JSON.parse(JSON.stringify(state)) });
      currentRevision = 1;
      sharedMasterConfigured = true;

      // The other supervisor gets there first: the file moves on to revision 2.
      const theirs = JSON.parse(window.__fileText);
      theirs.revision = 2;
      theirs.state.deputies[0].note = 'the other supervisor was here';
      window.__fileText = JSON.stringify(theirs);
      const writesBefore = window.__writes;

      state.deputies[0].note = 'my morning';
      try { await saveState(); } catch (e) { /* the app is meant to handle this */ }
      await new Promise((r) => setTimeout(r, 900));

      const onDisk = JSON.parse(window.__fileText);
      return {
        wrote: window.__writes > writesBefore,
        revision: onDisk.revision,
        theirNote: onDisk.state.deputies[0].note,
        draftKept: !!localStorage.getItem('sm_state_draft'),
        status: syncStatus,
      };
    });

    t.soft(!out.wrote, 'the master is not written over when it has moved on without us');
    t.softEq(out.revision, 2, 'it is still on their revision', String(out.revision));
    t.softEq(out.theirNote, 'the other supervisor was here',
      'and their work is exactly as they left it', out.theirNote);
    t.soft(out.draftKept, 'while our blocked changes are kept as a draft to re-apply');
    t.soft(/Rev 2|Conflict/.test(out.status), 'the status says where the master got to', out.status);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the shared file has been moved --------------------------------------------------------
  // The banner promises the changes are held locally. Until this was fixed the save threw before
  // writing anything, so a supervisor who worked a shift with the share offline and closed the
  // browser lost all of it.
  await withApp(base, { init: roster + fakeMaster('missing') + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installMaster();
      currentRevision = 1;
      sharedMasterConfigured = true;
      state.deputies[0].note = 'a shift worked while the share was offline';
      try { await saveState(); } catch (e) { /* handled by the app */ }
      await new Promise((r) => setTimeout(r, 400));
      const stored = JSON.parse(localStorage.getItem('sm_state') || 'null');
      return {
        status: syncStatus,
        failed: saveFailed,
        banner: (document.getElementById('globalBanners') || {}).textContent || '',
        onThisComputer: stored && stored.deputies[0].note,
      };
    });

    t.softEq(out.onThisComputer, 'a shift worked while the share was offline',
      'the work is on this computer even though the share could not be reached',
      String(out.onThisComputer));
    t.soft(out.failed, 'and it is flagged as not synced');
    t.soft(/OFFLINE|unavailable/i.test(out.banner), 'with a banner saying so', out.banner);
    /* "Saved on this computer" rather than "saved locally" -- plainer for the people reading it.
       What matters is the promise, and that it is kept: the check above proves the work is here. */
    t.soft(/saved on this computer|saved locally/i.test(out.banner),
      'the banner promises the work is held on this computer, and now that is true', out.banner);
    t.soft(/when it is back|when it's back|reconnect/i.test(out.banner),
      'and says what happens to it when the share comes back', out.banner);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the share is read-only ----------------------------------------------------------------
  await withApp(base, { init: roster + fakeMaster('readonly') + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installMaster();
      window.__fileText = JSON.stringify({ revision: 1, lastModified: new Date().toISOString(),
        state: JSON.parse(JSON.stringify(state)) });
      currentRevision = 1;
      sharedMasterConfigured = true;
      state.deputies[0].note = 'typed against a read-only share';
      try { await saveState(); } catch (e) { /* handled */ }
      await new Promise((r) => setTimeout(r, 400));
      const stored = JSON.parse(localStorage.getItem('sm_state') || 'null');
      return { writes: window.__writes, status: syncStatus,
               onThisComputer: stored && stored.deputies[0].note };
    });

    t.softEq(out.writes, 0, 'nothing is written to a share we are not allowed to write to');
    t.softEq(out.onThisComputer, 'typed against a read-only share',
      'but the work is still kept here', String(out.onThisComputer));
    t.soft(/permission/i.test(out.status), 'and the reason is on screen', out.status);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- the copy in front of them is the out-of-date one ----------------------------------------
  // Supervisors keep the app on their own desktop and point it at the shared file, so copies
  // drift: one desktop gets updated, another does not. The old copy is already stopped from
  // reading a schedule written by a newer schema -- that is what keeps it from writing everybody
  // back downgraded -- but it used to stop with "Data validation failed", which reads as a fault
  // in the shared file. The supervisor then goes looking at the one thing that is fine.
  await withApp(base, { init: roster + fakeMaster('ok') + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installMaster();
      const fromTheFuture = JSON.parse(JSON.stringify(state));
      fromTheFuture.schemaVersion = 999;
      fromTheFuture.build = 'Build 2099-01-01.99.99';
      window.__fileText = JSON.stringify({ revision: 4,
        lastModified: new Date().toISOString(), state: fromTheFuture });

      let message = '';
      try { await readMasterPayload(await getFileHandle('masterSchedule')); }
      catch (e) { message = String(e && e.message || e); }
      return { message, stillHere: state.deputies[0].name };
    });

    t.soft(/out of date/i.test(out.message),
      'the message says which copy is wrong, and it is this one', out.message);
    t.soft(/2099-01-01\.99\.99/.test(out.message) && /Build 2026/.test(out.message),
      'naming the build that wrote the file and the build reading it', out.message);
    t.soft(/Nothing has been changed/i.test(out.message),
      'and says plainly that nothing was touched, because the next thought is "have I broken it"',
      out.message);
    t.soft(!/validation/i.test(out.message),
      'rather than pointing at the shared file, which is the one thing that is fine', out.message);
    t.softEq(out.stillHere, 'ALPHA', 'the schedule on this computer is untouched');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
  // ---- behind, but not broken -------------------------------------------------------------------
  // The out-of-date banner only fires when the SCHEMA changes, which is rare. Most builds leave the
  // schema alone, so a supervisor on last month's copy reads and writes the shared schedule quite
  // happily and nothing says a word. That invisible drift is the only reason the guide has to carry
  // a blanket rule about never keeping your own copy.
  //
  // So an older copy is told, and is NOT stopped. Blocking a shift's work over a build number would
  // be worse than the drift it is warning about.
  await withApp(base, { init: roster + fakeMaster('ok') + answerAll }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__installMaster();
      const theirs = JSON.parse(JSON.stringify(state));
      theirs.build = 'Build 2099-01-01.99.99';
      window.__fileText = JSON.stringify({ revision: 2,
        lastModified: new Date().toISOString(), state: theirs });
      await reloadFromMaster();
      renderAll();
      const banner = document.getElementById('newerCopyBanner');
      return { banner: banner ? banner.textContent.replace(/\s+/g, ' ').trim() : '',
               blocked: !!document.getElementById('oldCopyBanner'),
               connected: /Connected/i.test(syncStatus), rev: currentRevision };
    });

    t.soft(/newer copy of the app/i.test(out.banner),
      'a copy that is behind is told so', out.banner.slice(0, 140));
    t.soft(/2099-01-01\.99\.99/.test(out.banner) && /2026/.test(out.banner),
      'naming the build that wrote the file and the one reading it', out.banner.slice(0, 200));
    /* This used to require the words "nothing is at risk". The banner says something more
       useful now -- what will happen, why, and what to do about it -- so this asks for that
       instead of a phrase. A notice a supervisor cannot act on is just an alarm. */
    t.soft(/will not write/i.test(out.banner) && /strip fields/i.test(out.banner),
      'told what this copy will and will not do, and why', out.banner.slice(0, 240));
    t.soft(/open the copy in/i.test(out.banner),
      'and where to go to carry on working, which is the part they can act on',
      out.banner.slice(0, 240));
    t.soft(!out.blocked, 'it is not the blocking out-of-date banner');
    t.soft(out.connected, 'the shift can carry on working', String(out.connected));
    t.softEq(out.rev, 2, 'and the schedule came through');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and the common case stays quiet ---------------------------------------------------------
  // Being the FIRST to upgrade is normal. A newer copy reading an older master must say nothing,
  // or the banner is on every screen in the building the day after an update and stops being read.
  await withApp(base, { init: roster + fakeMaster('ok') + answerAll }, async (page, pageErrors) => {
    const quiet = await page.evaluate(async () => {
      window.__installMaster();
      const theirs = JSON.parse(JSON.stringify(state));
      theirs.build = 'Build 2020-01-01.1.00';
      window.__fileText = JSON.stringify({ revision: 3,
        lastModified: new Date().toISOString(), state: theirs });
      await reloadFromMaster();
      renderAll();
      return !document.getElementById('newerCopyBanner');
    });
    t.soft(quiet, 'a newer copy reading an older schedule says nothing at all');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
