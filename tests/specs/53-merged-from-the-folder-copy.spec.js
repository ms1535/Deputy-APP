'use strict';
// Two copies of this app were being worked on at once.
//
// One lived on the branch and picked up the share-down warning, the printed pass-on, the local
// fallback folder and the three printable sheets. The other lived in the unit folder, carried a
// different build marker, and picked up five things of its own. Neither contained the other, and
// the app kept saying there was a newer copy in the folder -- which was true by date and false
// by content, because "newer" is the only question a date can answer.
//
// This is the merge. The five below came from the folder copy and are pinned here so they
// cannot be lost again the next time the two are reconciled.

const { withApp } = require('../lib');

const seeded = `localStorage.setItem('jail_inventory_done','skip');`;

const ROSTER = `
  document.getElementById('postInput').value = 'E5';
  currentRoster = [
    { id: '0093341', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '0093342', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] },
  ];
  saveRosterData(); filterRoster();
`;

exports.name = 'the work that was only in the unit folder';

exports.run = async (base, t) => {
  // ---- Who refused their meds ------------------------------------------------------------------
  // Nursing gives them; the deputy watches it happen. Taking them is routine and stays in the
  // app. A refusal is the fact medical may need months later, so it goes on the shift log by
  // name -- and it is asked once when the pass is finished, not per inmate as it runs, because
  // the deputy is walking with the nurse rather than standing at the screen.
  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const done = handleToggle('MEDS');          // nurse arrives
      await new Promise((r) => setTimeout(r, 20));
      const started = log.filter((e) => /MED PASS STARTED/.test(e.text || '')).length;
      handleToggle('MEDS');                       // pass finished -- the checklist opens
      await new Promise((r) => setTimeout(r, 20));
      const open = document.getElementById('medRefusalOverlay').classList.contains('open');
      const rows = document.querySelectorAll('#medRefusalList input').length;
      document.querySelector('#medRefusalList input[value="1"]').checked = true;
      updateMedRefusalCount();
      const btn = document.getElementById('medRefusalSave').textContent;
      finishMedRefusalPicker(true);
      await done;
      return { started, open, rows, btn,
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });

    t.eq(out.started, 1, 'starting the pass says the nurse is on the post');
    t.soft(out.open, 'finishing it asks who refused');
    t.eq(out.rows, 2, 'with every inmate on the roster to choose from');
    t.soft(/Record 1 Refusal$/.test(out.btn), 'and the button counts them', out.btn);
    t.soft(/MEDICATION REFUSAL -- 1B BRAVO, BRENDAN/.test(out.events.join('|')),
      'the refusal goes on the log by name and cell', out.events.slice(-1)[0]);
    t.soft(!/ALPHA/.test(out.events.filter((e) => /REFUSAL/.test(e)).join('|')),
      'and nobody who took them is named as refusing');
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Nobody refusing is still worth recording: it says the question was asked.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const done = handleToggle('MEDS');
      await new Promise((r) => setTimeout(r, 20));
      handleToggle('MEDS');
      await new Promise((r) => setTimeout(r, 20));
      finishMedRefusalPicker(false);
      await done;
      return log.filter((e) => e.type === 'event').map((e) => e.text);
    });
    t.soft(/MED PASS -- NO REFUSALS/.test(out.join('|')),
      'an empty selection records that everybody took them, which is not the same as silence',
      out.slice(-1)[0]);
  });

  // ---- An appointment reaches the taskbar ---------------------------------------------------------
  // The window title is the one place this app is visible while it is behind something else.
  // A man due at court is worth that as much as a round is -- but there is one title, so it has
  // to carry the most urgent thing rather than the most recent.
  await withApp(base, { init: seeded }, async (page) => {
    const out = await page.evaluate(() => {
      const at = (mins) => { appointments = [{ id: 1, name: 'ALPHA, ANDREW', cell: '1A',
        place: 'Court', dueMs: Date.now() + mins * 60000 }]; return appointmentTitleState(); };
      return { none: (appointments = [], appointmentTitleState()),
               far: at(90), soon: at(10), late: at(-5) };
    });
    t.eq(out.none, '', 'nothing on the title with no appointments');
    t.eq(out.far, '', 'nor for one that is hours away');
    t.eq(out.soon, 'APPT SOON', 'one coming up says so');
    t.eq(out.late, 'APPT LATE', 'and one already missed says that instead');
  });

  // An overdue round still wins: it is the thing that has to be answered first.
  await withApp(base, { init: seeded }, async (page) => {
    const title = await page.evaluate(() => {
      appointments = [{ id: 1, name: 'ALPHA, ANDREW', cell: '1A', place: 'Court',
                        dueMs: Date.now() - 5 * 60000 }];
      setTitleState('OVERDUE');
      return document.title;
    });
    t.soft(/ROUND OVERDUE/.test(title),
      'an overdue round outranks a late appointment on the one title there is', title);
  });

  // ---- A tag comes off by position, not by its text -------------------------------------------------
  // An inline handler is JS source inside an HTML attribute. A tag carrying a quote would end
  // the string literal and kill every button on that row -- the way an apostrophe in a name
  // once did. The row index cannot do that.
  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      currentRoster[0].tags = ['SP', "O'BRIEN SAYS"];
      saveRosterData(); filterRoster();
      const html = document.getElementById('rosterList').innerHTML;
      appConfirm = async () => true;
      await removeTagFromInmateAt(0, 1);
      return { html, left: currentRoster[0].tags.slice() };
    });
    t.soft(/removeTagFromInmateAt\(0, 1\)/.test(out.html),
      'the tag is addressed by where it sits on the row', out.html.slice(0, 300));
    // The point of the change: no handler anywhere carries a tag's text, so no tag's text can
    // end the string it sits in.
    const handlers = out.html.match(/onclick="removeTagFromInmateAt\([^"]*\)"/g) || [];
    t.soft(handlers.length === 2 && handlers.every((h) => /^onclick="removeTagFromInmateAt\(\d+, \d+\)"$/.test(h)),
      'and every tag handler carries numbers only, never the text', JSON.stringify(handlers));
    t.soft(!/tag-O/.test(out.html),
      'a tag with no colour of its own does not get a class invented for it', out.html.slice(0, 300));
    t.eq(out.left.join(','), 'SP', 'clicking it takes off the one that was clicked');
  });

  // ---- Print a new floorboard before you go ----------------------------------------------------------
  // The board on the wall is the next shift's picture of the unit. If the count moved and
  // nobody printed a new one, they inherit yesterday's.
  await withApp(base, { init: seeded }, async (page) => {
    const out = await page.evaluate(() => {
      const el = document.getElementById('floorboardAlert');
      const read = () => ({ shown: el.style.display === 'block', text: el.textContent });
      currentRoster = [{ id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
                       { id: '2', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] }];
      shiftStartRosterCount = 2;
      floorboardSavedAtCount = null;
      isOnRound = false; deadline = Date.now() + 1000;
      shiftIsOver = () => true;                // wrapping up, which is when this is raised

      lastFloorboardAlertKey = null; updateFloorboardReminder();
      const same = read();

      currentRoster.push({ id: '3', cell: '1C', name: 'CHARLIE, MARCUS', tags: [] });
      lastFloorboardAlertKey = null; updateFloorboardReminder();
      const moved = read();

      floorboardSavedAtCount = 3;              // they pressed save
      lastFloorboardAlertKey = null; updateFloorboardReminder();
      const saved = read();

      currentRoster.push({ id: '4', cell: '1D', name: 'DELTA, DAVID', tags: [] });
      lastFloorboardAlertKey = null; updateFloorboardReminder();
      const movedAgain = read();
      return { same, moved, saved, movedAgain };
    });

    t.soft(!out.same.shown, 'a count that has not moved is not nagged about');
    t.soft(out.moved.shown, 'a count that has moved asks for a new board');
    t.soft(/was 2, N\/C is 3/.test(out.moved.text),
      'saying what it was and what it is', out.moved.text);
    t.soft(/End of Shift Paperwork/.test(out.moved.text),
      'and where the button is', out.moved.text);
    t.soft(!out.saved.shown, 'printing one clears it');
    t.soft(out.movedAgain.shown,
      'and taking another one in after that asks again -- a board saved at 3 is wrong at 4');
  });

  // Mid-shift it stays quiet: the number is going to change again before anybody goes home.
  await withApp(base, { init: seeded }, async (page) => {
    const shown = await page.evaluate(() => {
      currentRoster = [{ id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      shiftStartRosterCount = 5;
      floorboardSavedAtCount = null;
      isOnRound = false; deadline = Date.now() + 20 * 60000;
      shiftIsOver = () => false;               // mid-shift
      lastFloorboardAlertKey = null; updateFloorboardReminder();
      return document.getElementById('floorboardAlert').style.display === 'block';
    });
    t.soft(!shown, 'nothing is said mid-shift, when the count will move again anyway');
  });

  // ---- The haircut list follows the roster ------------------------------------------------------------
  // A man who has moved cell, or left the unit, must not still be on it -- you walk to a cell
  // he is not in.
  await withApp(base, { init: seeded }, async (page) => {
    const out = await page.evaluate(() => {
      loadHaircuts();
      currentRoster = [{ id: '0093341', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      haircutList = [
        { id: '0093341', cell: '2C', name: 'ALPHA, ANDREW' },   // moved cell since he asked
        { id: '0099999', cell: '1B', name: 'GONE, GERALD' },    // left the unit
      ];
      syncHaircutsWithRoster();
      return haircutList.map((h) => h.name + ' ' + h.cell);
    });
    t.eq(out.length, 1, 'a man who has left the unit comes off the haircut list');
    t.eq(out[0], 'ALPHA, ANDREW 1A',
      'and a man who moved cell is followed to the cell he is actually in');
  });

  // Before the list has been read back it must not be synced against an empty roster, or a real
  // list gets written over with nothing.
  await withApp(base, { init: seeded }, async (page) => {
    const kept = await page.evaluate(() => {
      haircutsLoaded = false;
      currentRoster = [];
      haircutList = [{ id: '1', cell: '1A', name: 'ALPHA, ANDREW' }];
      syncHaircutsWithRoster();
      return haircutList.length;
    });
    t.eq(kept, 1, 'nothing is synced away before the list has been loaded');
  });
};
