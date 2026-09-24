'use strict';
// Fixes from Grok's review of build 2026-09-20.6, each confirmed against the code first.
//
// 1. The taskbar title never showed an appointment. appointmentTitleState() worked out APPT
//    LATE / APPT SOON and setTitleState() painted both as the plain title -- it only knew the
//    round states. Late now blinks like an overdue round; soon is steady; an overdue round
//    still outranks both. The late re-nag is two minutes, not five.
// 2. Adding work from another device merged, saved and then announced it; a comment claimed a
//    "decline" that did not exist. It now says what it would add and asks, and a no puts
//    everything back.
// 3. The floorboard reminder asked for a printed floorboard and only cleared on the .xlsx save.
// 4. Zoom and Video Visit are appointment places.
// Cleanups: onclick arguments that broke on an apostrophe, an unescaped meds label, and
// mailto links built with encodeURI.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'fixes from the Grok review';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    // ---- 1. Appointments on the taskbar ------------------------------------------------------
    const titles = await page.evaluate(() => {
      const out = {};
      document.getElementById('shiftStartInput').value = '07:00';
      const e = new Date(Date.now() + 6 * 3600000);
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
      lastRoundCompleteTime = new Date(Date.now() - 600000); isOnRound = false; heldOverShiftMs = null;
      deadline = Date.now() + 40 * 60000;
      appointments = [{ id: 1, name: 'ALPHA, ANDREW', cell: '1A', where: 'Zoom', dueMs: Date.now() + 10 * 60000 }];
      tick(); out.soon = document.title;
      appointments[0].dueMs = Date.now() - 3 * 60000;
      tick(); const a = document.title; tick(); const b = document.title;
      out.late = [a, b];
      deadline = Date.now() - 5000;
      tick(); out.roundWins = document.title;
      appointments = []; deadline = Date.now() + 40 * 60000; tick(); out.clear = document.title;
      out.nag = APPT_NAG_MS; out.places = APPT_PLACES.slice(0, 2);
      return out;
    });
    t.ok(/Appointment soon/.test(titles.soon), 'an appointment coming up shows on the taskbar', titles.soon);
    t.ok(titles.late.every((x) => /APPOINTMENT LATE/.test(x)) && titles.late[0] !== titles.late[1],
      'a late appointment blinks on the taskbar', JSON.stringify(titles.late));
    t.ok(/ROUND OVERDUE/.test(titles.roundWins), 'an overdue round still outranks it', titles.roundWins);
    t.ok(!/Appointment|ROUND/.test(titles.clear), 'and the title goes back to plain when both are gone', titles.clear);
    t.eq(titles.nag, 120000, 'a late appointment is said again every two minutes');
    t.eq(JSON.stringify(titles.places), JSON.stringify(['Zoom', 'Video Visit']), 'Zoom and Video Visit are on the place list');

    // ---- 2. Adding work from another device asks first -----------------------------------------
    const merge = await page.evaluate(async () => {
      const said = [];
      let answer = false;
      appConfirm = async (m) => { said.push(m); return answer; };
      appAlert = async (m) => { said.push(m); };
      const theirs = { format: 2, data: {
        jail_timer_state_final: JSON.stringify({ log: [
          { type: 'complete', time: new Date(Date.now() - 30 * 60000).toISOString() },
          { type: 'event', time: new Date(Date.now() - 31 * 60000).toISOString(), text: 'FROM THE PHONE' }] }) } };
      const run = () => new Promise((resolve) => {
        const file = new File([JSON.stringify(theirs)], 'phone.json', { type: 'application/json' });
        const ev = { target: { files: [file], value: 'x' } };
        const done = setInterval(() => { if (ev.target.value === '') { clearInterval(done); resolve(); } }, 20);
        handleMergeFileSelect(ev);
      });
      const before = log.length, storedBefore = localStorage.getItem('jail_timer_state_final');
      await run();
      const declined = { asked: /Add these in\?/.test(said.join(' ')), log: log.length === before,
        stored: localStorage.getItem('jail_timer_state_final') === storedBefore };
      answer = true; said.length = 0;
      await run();
      const accepted = { added: log.some((e) => e.text === 'FROM THE PHONE'),
        stored: /FROM THE PHONE/.test(localStorage.getItem('jail_timer_state_final') || '') };
      return { declined, accepted };
    });
    t.ok(merge.declined.asked, 'it says what it would add and asks before adding anything');
    t.ok(merge.declined.log && merge.declined.stored, 'saying no leaves the log and storage exactly as they were', JSON.stringify(merge.declined));
    t.ok(merge.accepted.added && merge.accepted.stored, 'saying yes adds it and saves it', JSON.stringify(merge.accepted));

    // ---- 3. Printing a floorboard clears the reminder ----------------------------------------
    const fb = await page.evaluate(async () => {
      window.print = () => {};
      currentRoster = [{ id: '1', cell: '1A', name: 'A, B', tags: [] }, { id: '2', cell: '1B', name: 'C, D', tags: [] }];
      shiftStartRosterCount = 1; floorboardSavedAtCount = null;
      deadline = Date.now() - 60000;
      const e = new Date(Date.now() - 60000);
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
      document.getElementById('shiftStartInput').value =
        String(new Date(e.getTime() - 8 * 3600000).getHours()).padStart(2, '0') + ':00';
      updateFloorboardReminder();
      const shownBefore = getComputedStyle(document.getElementById('floorboardAlert')).display !== 'none';
      const text = document.getElementById('floorboardAlert').textContent;
      await printFloorboard();
      const shownAfter = getComputedStyle(document.getElementById('floorboardAlert')).display !== 'none';
      return { shownBefore, shownAfter, text };
    });
    t.ok(fb.shownBefore && /Print or save/.test(fb.text), 'the count changed: the reminder asks to print or save', fb.text);
    t.eq(fb.shownAfter, false, 'printing a floorboard clears it, not only saving the .xlsx');

    // ---- Cleanups ------------------------------------------------------------------------------
    const clean = await page.evaluate(() => {
      const h = document.createElement('div');
      h.innerHTML = `<button onclick="window.__got = (${jsArg("O'BRIEN 1A")})">x</button>`;
      document.body.appendChild(h); h.firstChild.click(); h.remove();
      return { got: window.__got, mail: mailtoAddress('sgt.smith@county.gov?cc=someone@else.gov'),
               meds: escapeHTML('<b>') };
    });
    t.eq(clean.got, "O'BRIEN 1A", 'a value with an apostrophe reaches the click handler intact');
    t.ok(/^sgt\.smith@county\.gov%3Fcc%3Dsomeone@else\.gov$/.test(clean.mail), 'a ? in an address cannot start a query in the mailto link', clean.mail);
    t.ok(await page.evaluate(() => /escapeHTML\(MED_PASS_LABEL\[r\.meds\] \|\| r\.meds\)/.test(document.documentElement.innerHTML)),
      'the meds label is escaped before it goes into the roster row');

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
