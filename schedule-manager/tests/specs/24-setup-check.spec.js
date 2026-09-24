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
    /* And ONE problem, not two. A machine with no roster also has no Leave Book linked, but
       naming both puts a supervisor in front of a list where the second item cannot usefully be
       done yet -- a Leave Book links to names that are not there, so every entry in it comes back
       unmatched. The roster row's own button establishes both from the one folder. The Leave Book
       gets its own row the moment there is a roster for it to match against, which the next block
       is here to prove: deferred, never quietly dropped. */
    t.soft(!rows.some((r) => /^TODO .*Leave Book/i.test(r)),
      'and does not also name the Leave Book, which cannot usefully be linked yet',
      rows.join(' | '));

    const fixable = await page.evaluate(() =>
      setupChecks().filter((c) => !c.ok).every((c) => !!c.button));
    t.soft(fixable, 'everything it complains about has the button that fixes it');

    // The supervisor is on the daily screen, so that is where they are told.
    const banner = await page.evaluate(() => {
      const el = document.getElementById('setupCheckBanner');
      return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    });
    t.soft(/1 thing needs setting up/.test(banner),
      'the daily screen counts what is outstanding', banner);
    t.soft(/daily screen works either way/.test(banner),
      'and says the day still works, so nobody thinks the app is broken', banner);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- deferred, not dropped -------------------------------------------------------------------
  // The other half of the block above, and the one that matters. Holding the Leave Book back until
  // there is a roster is only reasonable if it comes back the moment there is one. If it ever
  // stopped coming back, a supervisor would have an unlinked Leave Book that nothing on any screen
  // mentions -- leave silently never read, and a board that looks perfectly normal while it is
  // wrong.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const rows = await page.evaluate(() => {
      liveLeaveBookStatus = 'Not linked';
      return setupChecks().map((c) => (c.ok ? 'OK ' : 'TODO ') + c.title);
    });
    t.soft(rows.some((r) => /^TODO .*Leave Book is not linked/i.test(r)),
      'with a roster in, the Leave Book is named again', rows.join(' | '));
    t.soft(!rows.some((r) => /^TODO .*roster/i.test(r)),
      'and the roster is no longer the thing in the way', rows.join(' | '));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- every route on a bare machine goes to the same place ------------------------------------
  // Three things offer to fix an empty app: the setup check, the empty board, and the blue Next
  // step banner on the daily screen. The banner was still sending people to the quarterly-sheet
  // paste page after the other two had moved to the folder. A supervisor who takes the button in
  // front of them and lands somewhere different from the one the guide describes concludes they
  // have done it wrong -- and they are the least likely person to work out that both are fine.
  await withApp(base, {}, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const step = setupNextStep();
      renderAll();
      const banner = document.querySelector('.next-step-banner button');
      return { action: step && step.action, onclick: step && step.onclick,
               button: banner ? banner.getAttribute('onclick') : '' };
    });
    t.soft(/schedule folder/i.test(out.action || ''),
      'the daily screen offers the same thing the setup check does', String(out.action));
    t.softEq(out.button, 'linkScheduleFolder()',
      'and its button goes there, rather than to the paste page', String(out.button));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- leaving setup leaves the screen it was on -----------------------------------------------
  // Return to Daily View set the current tab without switching which pane was hidden, so the
  // realignment screen stayed up. Daily mode hides the setup tabs, so there was nothing obvious
  // to press to get out of it.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      goNextStep('alignment');
      const wentThere = !document.getElementById('pane-alignment').hidden;
      toggleSetupMode();
      return { wentThere, tab: current.tab,
               alignment: document.getElementById('pane-alignment').hidden,
               today: document.getElementById('pane-today').hidden };
    });
    t.soft(out.wentThere, 'the realignment screen opens when it is asked for');
    t.softEq(out.tab, 'today', 'and Return to Daily View goes back to Today');
    t.soft(out.alignment, 'the realignment pane is actually hidden, not just left behind');
    t.soft(!out.today, 'and the daily screen is the one on show');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a company with nobody on it is not "loaded" ---------------------------------------------
  // Three companies share one app and one shared schedule. Setting up A Company told B Company
  // "The roster is loaded -- 0 on the books for B Company", because the helper behind that row
  // ignored the shift it was handed and answered for the whole file. The one screen whose job is
  // to say what this machine still needs was telling the second supervisor they had finished
  // before they had started, and the number sat right there in the sentence contradicting it.
  await withApp(base, {
    init: seed({
      shifts: ['A Company', 'B Company'],
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5', shift: 0 }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const [a, b] = state.shifts.map((x) => x.id);
      const rowFor = (id) => {
        current.shiftId = id;
        const row = setupChecks().find((c) => /roster/i.test(c.title));
        return (row.ok ? 'OK ' : 'TODO ') + row.title + ' -- ' + row.detail;
      };
      const seen = { a: rowFor(a), b: rowFor(b) };
      current.shiftId = a;
      return seen;
    });

    t.soft(/^OK/.test(out.a), 'the company that has a roster says so', out.a);
    t.soft(/^TODO/.test(out.b),
      'and the company with nobody on it still needs one, whatever the other company did', out.b);
    t.soft(!/0 on the books/.test(out.b),
      'never "loaded" with a count of nobody, which is the sentence arguing with itself', out.b);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- nothing to match against ----------------------------------------------------------------
  // Found on a real machine: C Company had no roster, its leave book was linked, and the setup
  // check offered "29 leave book names are not matched to anybody" with a Match names button. The
  // dialog opened 29 dropdowns whose only option was "leave it unmatched for now", because there
  // was nobody to pick. A supervisor can work down every one of them and change nothing.
  //
  // Same mistake as naming the Leave Book before the roster, and it costs more, because this one
  // looks like real work. Nothing is lost by waiting: a row that matches nobody is skipped at
  // import, never stored half-attached, and the rows are kept so the next sync places them.
  await withApp(base, {
    init: seed({
      shifts: ['A Company', 'C Company'],
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5', shift: 0 }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const [a, c] = state.shifts.map((x) => x.id);
      // The leave book is linked and read while C Company has nobody on it.
      current.shiftId = c;
      importJakLeaveRows([
        { name: 'HINES, KENOSHA', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
        { name: 'ABID, IMAD', type: 'VA8', hours: 8, date: '2026-08-13', section: 'leave' },
      ], 'eDocs', c);

      const rowsFor = (id) => {
        current.shiftId = id;
        return setupChecks().map((x) => (x.ok ? 'OK ' : 'TODO ') + x.title);
      };
      const empty = rowsFor(c);
      const orphans = state.leave.filter((l) => !deputy(l.deputyId)).length;
      current.shiftId = a;
      return { empty, orphans, leave: state.leave.length };
    });

    t.soft(!out.empty.some((r) => /not matched to anybody/i.test(r)),
      'a company with no roster is not asked to match names against it', out.empty.join(' | '));
    t.soft(out.empty.some((r) => /^TODO .*roster/i.test(r)),
      'it is asked for the roster, which is the thing actually in the way', out.empty.join(' | '));

    // The half of the answer that decides whether any of this is recoverable.
    t.softEq(out.orphans, 0, 'and no leave was stored pointing at nobody');
    t.softEq(out.leave, 0, 'an unmatched row is skipped rather than half-imported');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it comes back once there is a roster --------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const rows = await page.evaluate(() => {
      importJakLeaveRows([
        { name: 'SOMEBODY ELSE', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
      ], 'eDocs', current.shiftId);
      return setupChecks().map((x) => (x.ok ? 'OK ' : 'TODO ') + x.title);
    });
    t.soft(rows.some((r) => /not matched to anybody/i.test(r)),
      'with a roster in, an unmatched name is worth naming again', rows.join(' | '));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- help, on a machine where nothing is set up yet -------------------------------------------
  // The first thing somebody does with an app they have not seen is look for Help, and that is
  // exactly the moment when the least is working. So the panel is in the file: it opens on a bare
  // machine, with no roster, no links and no guide anywhere near it.
  //
  // The obvious version -- a button that opens the PDF -- is dead the moment the guide is not
  // sitting beside the app, and nothing can check whether it is there first: reading it would be
  // a fetch, which this app may never do. So the guide is a link OUT of the panel, and the panel
  // says where the file should be, which is the answer somebody needs when the link does nothing.
  await withApp(base, {}, async (page, pageErrors) => {
    const help = await page.evaluate(async () => {
      showHelp();
      await new Promise((r) => setTimeout(r, 60));
      const body = document.getElementById('modalBody');
      const links = Array.from(body.querySelectorAll('a')).map((a) => a.getAttribute('href'));
      const out = { text: body.textContent.replace(/\s+/g, ' ').trim(), links,
                    external: links.filter((h) => /^[a-z]+:|^\/\//i.test(h)) };
      closeModal(null);
      return out;
    });

    t.soft(/do not type anything/i.test(help.text),
      'the panel opens on a machine where nothing is set up', help.text.slice(0, 120));
    t.soft(/Log Call-In/.test(help.text) && /Overtime/.test(help.text) && /Print/.test(help.text),
      'and covers the three things the job actually is', help.text.slice(0, 300));
    t.soft(help.links.indexOf('Schedule_Manager_Guide.pdf') >= 0,
      'the full guide is one press away', JSON.stringify(help.links));
    t.soft(/not there/i.test(help.text),
      'and it says what it means when that link does nothing, which is the case it cannot detect');
    t.softEq(help.external.length, 0,
      'nothing in here reaches off this machine', JSON.stringify(help.external));
    t.soft(/Build 20/.test(help.text),
      'the build is on it, because that is the first thing anybody asks on the phone');

    const button = await page.evaluate(() =>
      !!document.querySelector('button[onclick="showHelp()"]'));
    t.soft(button, 'and there is a Help button to reach it from');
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
        problems: setupChecks().filter((c) => !c.ok && !c.optional).length,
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

  // ---- the check runs on every render, so it may not do any real work -----------------------
  // It used to count the unmatched names by walking every row of the leave book and resolving
  // each one. On the real book that is 5,175 rows against 95 deputies: 330ms, on every click in
  // the app, for a number that only changes when an import runs. The import already knows it.
  //
  // The record is kept per shift -- each one links its own leave book -- so the count comes from
  // lastLeaveImports[current.shiftId] rather than a single global.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'E5' }, { name: 'J HARGER', group: 'M/T' },
                 { name: 'S HARGER', group: 'M/T' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      // Enough rows that walking them would show up plainly against not walking them.
      const rows = [];
      for (let i = 0; i < 4000; i++) {
        rows.push({ name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' });
        rows.push({ name: 'HARGER', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' });
      }
      importJakLeaveRows(rows, 'big.xlsx');

      setupChecks();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) setupChecks();
      const per = (performance.now() - t0) / 20;

      const title = (setupChecks().find((c) => /not matched/i.test(c.title)) || {}).title || '';
      return { per, title, rows: rows.length, cached: (lastLeaveImports[current.shiftId] || {}).unmatchedNames };
    });

    t.soft(out.per < 25,
      'the setup check does not walk the whole leave book every time it renders',
      out.per.toFixed(1) + 'ms per call over ' + out.rows + ' rows');
    t.soft(/2 leave book names/.test(out.title),
      'and still reports the right number', out.title);
    t.softEq(out.cached, 2, 'which is the one the import already counted');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and the number follows what a person settles ------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ZALIPKSI', group: 'M/T', post: 'E5' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const rows = [
        { name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
        { name: 'STRANGER', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
      ];
      importJakLeaveRows(rows, 'book.xlsx');
      const before = (setupChecks().find((c) => /not matched/i.test(c.title)) || {}).title;
      state.nameAliases = { ZALIPSKI: state.deputies[0].id, STRANGER: 'none' };
      importJakLeaveRows(rows, 'book.xlsx');
      const after = setupChecks().find((c) => /not matched/i.test(c.title));
      return { before, gone: !after };
    });
    t.soft(/2 leave book names/.test(out.before), 'two names to settle to begin with', out.before);
    t.soft(out.gone, 'and once they are settled the row goes away rather than going stale');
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

  // ---- something optional and not done is neither a tick nor a fault ----------------------------
  // "✓ No automatic backup folder" in green. The tick says this is sorted; the words say it is not.
  // A supervisor reading that has been told two opposite things by the same line, and the one they
  // believe is the green.
  //
  // Nor is it a fault: nobody has to have a backup folder, and colouring it yellow would add it to
  // the count of things stopping this machine being ready when it stops nothing.
  //
  // So there is a third state, and this is it.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      setupOpen = true; applySetupMode(); showTab('settings'); renderAll();
      const rows = Array.from(document.querySelectorAll('.setup-checks .banner')).map((b) => ({
        tone: b.className.replace('banner', '').trim(),
        text: (b.querySelector('strong') || {}).textContent || '',
      }));
      return { rows, counted: setupChecks().filter((c) => !c.ok && !c.optional).length };
    });

    const backup = out.rows.find((r) => /backup folder/i.test(r.text));
    t.soft(!!backup, 'the backup folder is on the list', JSON.stringify(out.rows.map((r) => r.text)));
    t.softEq((backup || {}).tone, 'spare',
      'a thing that is optional and not done is neither green nor a warning',
      JSON.stringify(backup));
    t.soft(!/✓/.test((backup || {}).text || ''),
      'and carries no tick, because a tick beside "no backup folder" says the opposite of the words',
      JSON.stringify((backup || {}).text));

    /* Every other line is one or the other. The third state is for the genuinely optional, not a
       way of going quiet about things that do need doing. */
    const muddled = out.rows.filter((r) => r.tone === 'spare' && !/backup folder/i.test(r.text));
    t.softEq(muddled.length, 0, 'nothing else has gone quiet behind it',
      JSON.stringify(muddled));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
