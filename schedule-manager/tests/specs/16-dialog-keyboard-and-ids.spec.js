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

    const opened = await page.evaluate(() => ({
      open: $('modalOverlay').classList.contains('open'),
      focused: document.activeElement && document.activeElement.textContent,
    }));
    t.soft(opened.open, 'the dialog opens');
    t.softEq(opened.focused, 'Remove', 'and focus lands on the button that gets pressed most');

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

  // ---- Tab stays inside the dialog --------------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => {
      window.__answer = 'not yet';
      confirmBox('Remove ALPHA?', 'This cannot be undone.', 'Remove')
        .then((v) => { window.__answer = v; });
    });

    // Focus starts on the last button. Forward off the end has to come round to the first.
    await page.keyboard.press('Tab');
    t.softEq(await page.evaluate(() => document.activeElement.textContent), 'Cancel',
      'Tab off the end of the dialog comes round to the start, not out to the page behind');

    await page.keyboard.press('Shift+Tab');
    t.softEq(await page.evaluate(() => document.activeElement.textContent), 'Remove',
      'and Shift+Tab off the front comes round to the end');

    t.softEq(await page.evaluate(() => $('modalOverlay').contains(document.activeElement)), true,
      'focus never leaves the dialog while it is open');

    // Space on a focused button is the browser's own; check the answer comes back either way.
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
    const r = await page.evaluate(() => ({
      stamped: state.schemaVersion === SCHEMA_VERSION,
      newer: isFromNewerBuild({ schemaVersion: SCHEMA_VERSION + 1 }),
      same: isFromNewerBuild({ schemaVersion: SCHEMA_VERSION }),
      older: isFromNewerBuild({}),
    }));
    t.soft(r.stamped, 'what this build saves says which shape it is');
    t.soft(r.newer, 'a backup from a newer build is spotted');
    t.soft(!r.same, 'the same build is not');
    t.soft(!r.older, 'and neither is one saved before the stamp existed -- those still restore');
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
    const still = await page.evaluate(() => state.deputies.length);
    t.softEq(still, 1, 'it still opens -- no lineup at all is worse than an old one');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
