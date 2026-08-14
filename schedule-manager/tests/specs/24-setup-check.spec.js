'use strict';
// Handing the app to several supervisors means several machines, and each one has to be set up
// separately: the roster in, the Leave Book linked, permission given again after the browser
// restarts. None of that was visible anywhere. A supervisor found out by pressing something and
// watching nothing happen, which reads as "the app is broken" rather than "this machine is not
// finished".
//
// So there is one page that answers "is this computer ready", in sentences, with the button that
// fixes each thing -- and the daily screen says when it is worth going to look.
//
// Some of this cannot be removed, only made obvious. A browser will not hand a page a file
// without a click, and it forgets that permission when it restarts. That is a rule, not a fault.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
});

const titles = (page) => page.evaluate(() =>
  setupChecks().map((c) => (c.ok ? 'OK ' : 'TODO ') + c.title));

exports.name = 'one page says whether this computer is ready, and the daily screen points at it';

exports.run = async (base, t) => {
  // ---- a machine nobody has set up yet -----------------------------------------------------
  await withApp(base, {}, async (page, pageErrors) => {
    const rows = await titles(page);
    t.soft(rows.some((r) => /^TODO .*roster/i.test(r)),
      'a machine with no roster says so first', rows.join(' | '));
    t.soft(rows.some((r) => /^TODO .*Leave Book is not linked/i.test(r)),
      'and that the Leave Book is not linked on this computer', rows.join(' | '));

    const fixable = await page.evaluate(() =>
      setupChecks().filter((c) => !c.ok).every((c) => !!c.button));
    t.soft(fixable, 'everything it complains about has the button that fixes it');

    // The supervisor is on the daily screen, so that is where they are told.
    const banner = await page.evaluate(() => {
      const el = document.getElementById('setupCheckBanner');
      return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    });
    t.soft(/2 things need setting up/.test(banner),
      'the daily screen counts what is outstanding', banner);
    t.soft(/daily screen works either way/.test(banner),
      'and says the day still works, so nobody thinks the app is broken', banner);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a machine that is set up says nothing ------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      liveLeaveBookStatus = 'Updated just now (12 entries)';
      lastLeaveBookUpdate = 'today 06:02';
      sharedMasterConfigured = true;
      syncStatus = 'Connected — Rev 4';
      renderAll();
      return {
        problems: setupProblems(),
        banner: !!document.getElementById('setupCheckBanner'),
        rows: setupChecks().map((c) => (c.ok ? 'OK ' : 'TODO ') + c.title),
      };
    });
    t.softEq(out.problems, 0, 'a machine that is ready has nothing outstanding', out.rows.join(' | '));
    t.soft(!out.banner, 'and the daily screen stays quiet about it');
    t.soft(out.rows.some((r) => /Sharing with the other supervisors/.test(r)),
      'it confirms the shared schedule rather than staying silent', out.rows.join(' | '));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the permission the browser forgets every restart -------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const row = await page.evaluate(() => {
      leaveBookNeedsPermission = true;
      const c = setupChecks().find((x) => /permission/i.test(x.title));
      return c ? { title: c.title, detail: c.detail, button: c.button, ok: c.ok } : null;
    });
    t.soft(!!row, 'needing permission again is called out');
    t.soft(row && !row.ok, 'as something to do');
    t.soft(row && /restarts/i.test(row.detail),
      'and explains it is the browser forgetting, so it is expected rather than a fault',
      row && row.detail);
    t.soft(row && /Allow/i.test(row.button), 'with the one press that fixes it', row && row.button);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- names nobody has settled are leave that is not reaching the lineup --------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'E5' }],
    }),
  }, async (page, pageErrors) => {
    const row = await page.evaluate(() => {
      importJakLeaveRows([
        { name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
      ], 'book.xlsx');
      const c = setupChecks().find((x) => /not matched/i.test(x.title));
      return c ? { title: c.title, detail: c.detail, button: c.button } : null;
    });
    t.soft(!!row, 'an unmatched leave-book name shows up as something to do');
    t.soft(row && /show at work on days they are off/i.test(row.detail),
      'said in terms of what goes wrong on the floor', row && row.detail);
    t.softEq(row && row.button, 'Match names', 'with the way to settle it');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the safety net that fails the quietest -----------------------------------------------
  // The folder backup loses its permission on a browser restart exactly as the Leave Book does,
  // and the only sign used to be a line of status text on a tab nobody opens.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const rows = await page.evaluate(() => {
      const pick = (status) => {
        autoBackupStatus = status;
        const c = setupChecks().find((x) => /backup/i.test(x.title));
        return c ? { title: c.title, ok: c.ok, button: c.button, detail: c.detail } : null;
      };
      return {
        needsPermission: pick('Permission needed'),
        failed: pick('Backup failed'),
        notSetUp: pick('Not set up'),
        working: pick('Last backup: 14/08/2026 06:12'),
      };
    });

    t.soft(rows.needsPermission && !rows.needsPermission.ok,
      'a backup folder that lost its permission is something to do',
      rows.needsPermission && rows.needsPermission.title);
    t.soft(rows.needsPermission && /restarts/i.test(rows.needsPermission.detail),
      'and says it is the browser forgetting, same as the Leave Book',
      rows.needsPermission && rows.needsPermission.detail);
    t.soft(rows.failed && !rows.failed.ok, 'a backup that failed is too',
      rows.failed && rows.failed.title);
    t.soft(rows.failed && /still being saved on this computer/i.test(rows.failed.detail),
      'while making clear the schedule itself is not at risk',
      rows.failed && rows.failed.detail);

    t.soft(rows.notSetUp && rows.notSetUp.ok,
      'never having set one up is not a fault, just an offer',
      rows.notSetUp && rows.notSetUp.title);
    t.softEq(rows.notSetUp && rows.notSetUp.button, 'Choose backup folder',
      'with the way to turn it on');
    t.soft(rows.working && rows.working.ok && /Last backup/.test(rows.working.detail),
      'and a working one says when it last ran', rows.working && rows.working.detail);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a save that is not working outranks the setup nagging --------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      saveFailed = true;
      renderAll();
      return {
        setupBanner: !!document.getElementById('setupCheckBanner'),
        saveBanner: !!document.getElementById('saveFailBanner'),
        row: (setupChecks().find((c) => /did not go through/i.test(c.title)) || {}).button,
      };
    });
    t.soft(out.saveBanner, 'a save that failed is still the loud one');
    t.soft(!out.setupBanner,
      'and the setup count steps out of its way rather than stacking two banners');
    t.softEq(out.row, 'Save a backup', 'the check offers the way to protect the work');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
