'use strict';
// The dialog is the only way the app asks a question, and until now it could only be answered
// with a mouse. A supervisor part way through a roll call, hands on the keyboard, had no way to
// back out of one -- and after answering it, focus was dumped at the top of the page.
//
// Also here: the two things that make a state file safe to read back. Ids are written into
// inline onclick attributes all over this file, so an id has to be the shape this app writes or
// it is not loaded at all. And a backup from a newer build is refused rather than read and
// quietly stripped -- copies of this app of different ages sit on different desktops.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
});

exports.name = 'a dialog can be answered from the keyboard, and only ids this app wrote are loaded';

exports.run = async (base, t) => {
  // ---- Escape backs out, and focus goes back where it was ---------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => {
      $('btnToday').focus();
      window.__answer = 'not yet';
      confirmBox('Remove ALPHA?', 'This cannot be undone.', 'Remove')
        .then((v) => { window.__answer = v; });
    });

    // Focus is handed over in a requestAnimationFrame, so wait for it to land.
    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));
    const opened = await page.evaluate(() => ({
      open: $('modalOverlay').classList.contains('open'),
      inside: $('modalOverlay').contains(document.activeElement),
      focused: document.activeElement && document.activeElement.textContent,
    }));
    t.soft(opened.open, 'the dialog opens');
    t.soft(opened.inside,
      'and focus moves into it, so the keyboard is already where the question is', opened.focused);

    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => ({
      open: $('modalOverlay').classList.contains('open'),
      answer: window.__answer,
      focused: document.activeElement && document.activeElement.id,
    }));
    t.soft(!closed.open, 'Escape closes it');
    t.softEq(closed.answer, null, 'and answers it the same way clicking away does -- backed out');
    t.softEq(closed.focused, 'btnToday', 'focus goes back to the button they were on');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- backing out has to mean backing out ------------------------------------------------
  // Escape resolved with nothing rather than null, and every caller cancels on `=== null`. So
  // Escape walked straight past the guard and ran the rest of the function on a value that was
  // never given: Escape on Move answered "Training required", and Escape on the cover-days
  // picker wrote undefined over the arrangement and saved it. A deputy's standing cover for the
  // week, gone, with no dialog and nothing to undo it.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }, { name: 'Rover', min: 1 }],
      deputies: [
        { name: 'RELIEF', group: 'S/S', post: 'Rover' },
        { name: 'HOLDER', group: 'M/T', post: 'E5' },
      ],
    }),
  }, async (page, pageErrors) => {
    // RELIEF covers E5 on the two days its regular holder is off.
    await page.evaluate(async () => {
      const e5 = state.posts.find((p) => p.name === 'E5').id;
      state.deputies.find((d) => d.name === 'RELIEF').standingByDay = { 1: e5, 2: e5 };
      await saveState();
    });

    await page.evaluate(() => {
      editStandingByDay(state.deputies.find((d) => d.name === 'RELIEF').id);
    });
    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    const after = await page.evaluate(() => {
      const d = state.deputies.find((x) => x.name === 'RELIEF');
      const stored = JSON.parse(localStorage.getItem('sm_state'));
      const sd = stored.deputies.find((x) => x.name === 'RELIEF');
      return { live: d.standingByDay, disk: sd && sd.standingByDay };
    });
    t.softEq(after.live && Object.keys(after.live).length, 2,
      'looking at the cover days and backing out leaves them exactly as they were',
      JSON.stringify(after.live));
    t.softEq(after.disk && Object.keys(after.disk).length, 2,
      'and nothing was written over them on disk', JSON.stringify(after.disk));

    // The same guard, on the dialog a supervisor opens most.
    await page.evaluate(() => {
      window.__d = [];
      const ov = document.getElementById('modalOverlay');
      new MutationObserver(() => { if (ov.classList.contains('open'))
        window.__d.push(document.getElementById('modalTitle').textContent); })
        .observe(ov, { attributes: true, attributeFilter: ['class'] });
      current.date = '2026-08-12';
      askMove(state.deputies.find((d) => d.name === 'HOLDER').id);
    });
    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    const move = await page.evaluate(() => ({
      open: $('modalOverlay').classList.contains('open'),
      dialogs: window.__d.slice(),
      title: $('modalTitle').textContent,
    }));
    t.soft(!move.open, 'Escape on Move closes it rather than opening something else', move.title);
    t.softEq(move.dialogs.length, 1,
      'and backing out does not answer a question nobody asked', JSON.stringify(move.dialogs));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- Enter presses the button the dialog has highlighted ---------------------------------
  // Focus went to whatever came first in the box, which on a question is Cancel. So the blue
  // button said "this is what Enter does" and Enter did the opposite -- every "yes" in the app
  // had to be reached for with the mouse. Except where the answer cannot be taken back: those
  // keep Cancel, so a reflexive Enter backs out instead of removing somebody.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => {
      window.__a = 'pending';
      confirmBox('Print anyway?', 'It may run onto a second sheet.', 'Print anyway')
        .then((v) => { window.__a = v; });
    });
    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));
    t.softEq(await page.evaluate(() => document.activeElement.textContent), 'Print anyway',
      'an ordinary question focuses its own highlighted button');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    t.softEq(await page.evaluate(() => window.__a), true,
      'so Enter answers it, rather than quietly cancelling');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  await withApp(base, { init: roster }, async (page, pageErrors) => {
    // The real removal path, which is the one that matters.
    await page.evaluate(() => { removeDeputy(state.deputies[0].id); });
    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));

    const dialog = await page.evaluate(() => ({
      focused: document.activeElement.textContent,
      red: !!document.querySelector('#modalActions .danger'),
    }));
    t.softEq(dialog.focused, 'Cancel',
      'a dialog that removes somebody keeps focus on Cancel');
    t.soft(dialog.red, 'and marks the button that does it');

    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    t.softEq(await page.evaluate(() => state.deputies.length), 1,
      'so Enter on it backs out -- nobody is removed by a keystroke meant for something else');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- Tab stays inside the dialog --------------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => {
      window.__answer = 'not yet';
      confirmBox('Remove ALPHA?', 'This cannot be undone.', 'Remove')
        .then((v) => { window.__answer = v; });
    });

    await page.waitForFunction(() =>
      document.getElementById('modalOverlay').contains(document.activeElement));

    // Walk to the last control, then once more: it has to come round rather than step out to
    // the page behind the dialog.
    await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('#modalBox button'));
      items[items.length - 1].focus();
    });
    await page.keyboard.press('Tab');
    t.softEq(await page.evaluate(() => $('modalOverlay').contains(document.activeElement)), true,
      'Tab off the end of the dialog comes round to the start, not out to the page behind');

    await page.evaluate(() => { document.querySelector('#modalBox button').focus(); });
    await page.keyboard.press('Shift+Tab');
    t.softEq(await page.evaluate(() => $('modalOverlay').contains(document.activeElement)), true,
      'and Shift+Tab off the front comes round to the end');

    t.softEq(await page.evaluate(() => $('modalOverlay').contains(document.activeElement)), true,
      'focus never leaves the dialog while it is open');

    // Space on a focused button is the browser's own; check the answer comes back either way.
    await page.evaluate(() => { document.querySelector('#modalActions .primary').focus(); });
    await page.keyboard.press('Enter');
    t.softEq(await page.evaluate(() => window.__answer), true,
      'pressing the focused button answers the question');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- Enter in a field is the same as pressing the main button ---------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => {
      window.__typed = 'not yet';
      showModal('What is the note?', '<input id="tf" value="old text">', [
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, collect: () => document.getElementById('tf').value },
      ]).then((v) => { window.__typed = v; });
    });

    await page.waitForFunction(() => document.activeElement.id === 'tf');
    t.softEq(await page.evaluate(() => document.activeElement.id), 'tf',
      'a dialog that asks for something puts the cursor in the field');
    t.softEq(await page.evaluate(() => window.getSelection && document.activeElement.selectionStart === 0
      && document.activeElement.selectionEnd === document.activeElement.value.length), true,
      'with what is already there selected, so typing replaces it');

    await page.keyboard.type('new text');
    await page.keyboard.press('Enter');
    t.softEq(await page.evaluate(() => window.__typed), 'new text',
      'Enter in the field saves it -- no reaching for the mouse');
    t.softEq(await page.evaluate(() => $('modalOverlay').classList.contains('open')), false,
      'and the dialog closes');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- an id that is not the shape this app writes is not loaded --------------------------
  await withApp(base, {
    init: `localStorage.setItem('sm_state', JSON.stringify({
      postCatalogVersion: 1, shiftCatalogVersion: 1,
      shifts: [{ id:'sh_aco', name:'A-Co', order:1 }],
      groups: [], certs: [],
      posts: [ { id:'po_e5', name:'E5', min:{} },
               { id:"po_x'); alert(1); ('", name:'CRAFTED', min:{} } ],
      deputies: [ { id:'dep_ok', name:'ALPHA', standingPostId:'po_e5' },
                  { id:'dep_bad"><img src=x>', name:'CRAFTED' } ],
      leave: [], days: {}, otLog: []
    }));`,
  }, async (page, pageErrors) => {
    const s = await page.evaluate(() => ({
      posts: state.posts.filter((p) => p.name === 'CRAFTED').length,
      deputies: state.deputies.map((d) => d.name).join(','),
      badId: state.posts.some((p) => /['"<>]/.test(p.id)) || state.deputies.some((d) => /['"<>]/.test(d.id)),
    }));
    t.softEq(s.posts, 0, 'a post whose id is not one this app wrote is dropped');
    t.softEq(s.deputies, 'ALPHA', 'and so is a deputy, rather than being rendered into a handler');
    t.softEq(s.badId, false, 'nothing with a quote or an angle bracket in its id survives the load');
    t.soft(pageErrors.length === 0, 'and the app still starts', pageErrors[0]);
  });

  // ---- a file from a newer build is refused, not half-read --------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const base = { postCatalogVersion: 1, shiftCatalogVersion: 1, certs: [],
      shifts: [{ id: 'sh_aco', name: 'A-Co', order: 1 }], groups: [],
      posts: [{ id: 'po_e5', name: 'E5', min: {} }],
      deputies: [{ id: 'dep_ok', name: 'ALPHA', standingPostId: 'po_e5' }],
      leave: [], days: {}, otLog: [] };
    const r = await page.evaluate((b) => ({
      stamped: state.schemaVersion === SCHEMA_VERSION,
      newer: validate(Object.assign({ schemaVersion: SCHEMA_VERSION + 1 }, b)),
      same: validate(Object.assign({ schemaVersion: SCHEMA_VERSION }, b)),
      older: validate(Object.assign({}, b)),
    }), base);
    t.soft(r.stamped, 'what this build saves says which shape it is');
    t.softEq(r.newer, null, 'a backup from a newer build is refused rather than half-read');
    t.soft(r.same && r.same.deputies.length === 1, 'the same build reads');
    t.soft(r.older && r.older.deputies.length === 1,
      'and so does one saved before the stamp existed -- those still restore');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and an old copy of the app says so rather than quietly writing over the good data ---
  await withApp(base, {
    init: `localStorage.setItem('sm_state', JSON.stringify({
      schemaVersion: 99, build: 'Build 2099-01-01.1',
      postCatalogVersion: 1, shiftCatalogVersion: 1,
      shifts: [{ id:'sh_aco', name:'A-Co', order:1 }],
      groups: [], certs: [], posts: [{ id:'po_e5', name:'E5', min:{} }],
      deputies: [{ id:'dep_ok', name:'ALPHA', standingPostId:'po_e5' }],
      leave: [], days: {}, otLog: []
    }));`,
  }, async (page, pageErrors) => {
    const banner = await page.evaluate(() => {
      const el = document.getElementById('oldCopyBanner');
      return el ? el.textContent : '';
    });
    t.soft(/out of date/i.test(banner), 'an out-of-date copy of the app says so on the screen', banner);
    t.soft(/2099/.test(banner), 'and names the build that saved it', banner);
    // The real schedule is still in storage and must stay there: what is in memory is a seed.
    const kept = await page.evaluate(async () => {
      await saveState();
      const stored = JSON.parse(localStorage.getItem('sm_state'));
      return { build: stored.build, deputies: (stored.deputies || []).length };
    });
    t.softEq(kept.deputies, 1, 'and saving does not put a blank roster over the real one');
    t.soft(/2099/.test(String(kept.build)),
      'the newer file is left exactly as it was found', String(kept.build));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
