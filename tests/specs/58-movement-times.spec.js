'use strict';
// "If I'm away from the computer for a good time and someone new comes to the unit or someone
//  comes back from court, there is no way to edit that once the button is pushed."
//
// There wasn't. The out-time of somebody still out had an EDIT button; a return, an arrival
// and a move were fixed at the second the button was pressed, and that second was whenever the
// deputy got back to the desk. Now:
//
//   RETURNED asks when they came back, holding the current time (Enter keeps it) -- the same
//   shape going out has always had. A new arrival asks when they arrived.
//
//   "Fix a time on the movement sheet" in the floor tracker reaches every line from today --
//   return, arrival, release, move -- and the shift log keeps what it said and what it says now.

const { withApp } = require('../lib');

// Answers for the app's own boxes, queued in order. appDateTime takes the local
// "YYYY-MM-DDTHH:MM" its input would hand back.
const SCRIPTED = () => {
  window.__answers = [];
  window.__asked = [];
  const next = (kind, msg) => { window.__asked.push(kind + ': ' + msg); return window.__answers.length ? window.__answers.shift() : null; };
  appDateTime = async (msg) => next('when', msg);
  appSelect = async (msg) => next('select', msg);
  appPrompt = async (msg) => next('prompt', msg);
  appAlert = async (msg) => { window.__asked.push('alert: ' + msg); };
  appConfirm = async () => true;
  window.__local = (minsAgo) => {
    const d = new Date(Date.now() - minsAgo * 60000);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  window.__hhmm = (minsAgo) => fmtHHMM(new Date(Date.now() - minsAgo * 60000));
  currentRoster = [{ id: '0441001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
                   { id: '0441002', cell: '1B', name: 'BRAVO, BEN', tags: [] }];
  saveRosterData();
  // Shift under way: a round has been walked, so the clock is running.
  lastRoundCompleteTime = new Date(Date.now() - 20 * 60000);
  deadline = Date.now() + 30 * 60000;
  saveState();
};

exports.name = 'every time on the movement sheet can be put right afterwards';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');` },
    async (page, pageErrors) => {
      await page.evaluate(SCRIPTED);

      // Out to court 90 minutes ago.
      await page.evaluate(async () => {
        __answers.push('1A', 'Court', __local(90));
        await handleEscortClick();
      });

      // ---- RETURNED asks when ---------------------------------------------------------------
      let r = await page.evaluate(async () => {
        __asked = []; __answers.push(null);                 // closed the box
        await returnEscort(activeEscorts[0].id);
        return { out: activeEscorts.length, asked: __asked.join(' | ') };
      });
      t.ok(/When did ALPHA, ANDREW come back/.test(r.asked), 'RETURNED asks when they came back', r.asked);
      t.eq(r.out, 1, 'closing that box leaves them out -- nothing changed');

      r = await page.evaluate(async () => {
        __asked = []; __answers.push(__local(120));          // before he went out
        await returnEscort(activeEscorts[0].id);
        return { out: activeEscorts.length, asked: __asked.join(' | ') };
      });
      t.ok(r.out === 1 && /before ALPHA, ANDREW went out/.test(r.asked), 'a back-in time before the out-time is refused', r.asked);

      r = await page.evaluate(async () => {
        __answers.push(__local(30));
        await returnEscort(activeEscorts[0].id);
        const row = movementLog.find(m => m.name === 'ALPHA, ANDREW');
        return { out: activeEscorts.length, timeIn: row.timeIn, want: __hhmm(30), line: log[log.length - 1].text };
      });
      t.eq(r.out, 0, 'answered, they are back');
      t.eq(r.timeIn, r.want, 'the movement sheet has the time they actually came back, not when the button was pressed');
      t.ok(/ESCORT RETURNED: ALPHA, ANDREW \(1A\) from Court at \d\d:\d\d/.test(r.line), 'and the log says when', r.line);
      t.ok(await page.evaluate(() => getComputedStyle(document.getElementById('moveFixBtn')).display !== 'none'),
        'the fix-a-time link is there once the sheet has a line');

      // ---- A new arrival asks when ------------------------------------------------------------
      r = await page.evaluate(async () => {
        __asked = [];
        document.getElementById('newCell').value = '2A';
        document.getElementById('newInmate').value = 'DELTA, DAVID';
        document.getElementById('newSO').value = '0443608';
        document.getElementById('newStatus').value = 'NONE';
        __answers.push('Booking', __local(45));
        await addInmate();
        const row = movementLog.find(m => m.name === 'DELTA, DAVID');
        return { asked: __asked.join(' | '), timeIn: row && row.timeIn, want: __hhmm(45) };
      });
      t.ok(/When did DELTA, DAVID arrive/.test(r.asked), 'a new arrival asks when they arrived', r.asked);
      t.eq(r.timeIn, r.want, 'and the movement sheet takes that time');

      // ---- Fixing a return afterwards -------------------------------------------------------
      r = await page.evaluate(async () => {
        const i = movementLog.findIndex(m => m.name === 'ALPHA, ANDREW');
        __asked = []; __answers.push(String(i), 'in', __local(40));
        await correctMovementTime();
        const row = movementLog[i];
        return { timeIn: row.timeIn, want: __hhmm(40), line: log[log.length - 1].text, asked: __asked.join(' | ') };
      });
      t.eq(r.timeIn, r.want, 'a return can be corrected after the fact');
      t.ok(/MOVEMENT TIME EDITED: ALPHA, ANDREW \(1A\) Court -- in \d{4} → \d{4}/.test(r.line),
        'and the log keeps what it said and what it says now', r.line);

      // ---- Fixing an arrival: only one time, so it is not asked which ------------------------
      r = await page.evaluate(async () => {
        const i = movementLog.findIndex(m => m.name === 'DELTA, DAVID');
        __asked = []; __answers.push(String(i), __local(50));
        await correctMovementTime();
        return { timeIn: movementLog[i].timeIn, want: __hhmm(50), asked: __asked.join(' | ') };
      });
      t.eq(r.timeIn, r.want, 'an arrival time can be corrected');
      t.ok(/When did DELTA, DAVID actually arrive/.test(r.asked) && !/Which time/.test(r.asked),
        'straight to the time -- an arrival has only one', r.asked);

      // ---- The out-time of somebody still out moves the live row too -------------------------
      r = await page.evaluate(async () => {
        __answers.push('1B', 'Hospital', __local(20));
        await handleEscortClick();
        const i = movementLog.findIndex(m => m.name === 'BRAVO, BEN');
        __answers.push(String(i), __local(35));
        await correctMovementTime();
        return { live: fmtHHMM(new Date(activeEscorts[0].timeOutMs)), sheet: movementLog[i].timeOut, want: __hhmm(35) };
      });
      t.ok(r.live === r.want && r.sheet === r.want, 'correcting the out-time of somebody still out moves both', JSON.stringify(r));

      // ---- A change of date alone is a change -----------------------------------------------
      // Same clock time, one day earlier -> today. Compared as HHMM these were "the same", and
      // the correction was silently dropped.
      r = await page.evaluate(async () => {
        const today = Date.now() - 60 * 60000;
        const yesterday = today - 24 * 3600000;
        movementLog.push({ timeIn: 'X', timeOut: fmtHHMM(new Date(yesterday)), outMs: yesterday,
          destination: 'TO: Another Housing Unit', name: 'ECHO, ED', cell: '3A', so: '0445001', remarks: '3' });
        saveMovementLog();
        const i = movementLog.length - 1;
        __answers.push(String(i), __local(60));
        await correctMovementTime();
        return { ms: movementLog[i].outMs, want: Math.floor(today / 60000), line: log[log.length - 1].text };
      });
      t.eq(Math.floor(r.ms / 60000), r.want, 'moving a time to another day at the same clock time is saved');
      t.ok(/ECHO, ED .* out \d{1,2}\/\d{1,2} -\d{4} → \d{4}/.test(r.line),
        'and the log shows the date it was moved from', r.line);

      // ---- Refused: in the future, and in before out ----------------------------------------
      r = await page.evaluate(async () => {
        const i = movementLog.findIndex(m => m.name === 'ALPHA, ANDREW');
        const before = movementLog[i].timeIn;
        __asked = []; __answers.push(String(i), 'in', __local(-30));
        await correctMovementTime();
        const future = movementLog[i].timeIn === before && /future/.test(__asked.join(' '));
        __asked = []; __answers.push(String(i), 'in', __local(200));
        await correctMovementTime();
        const early = movementLog[i].timeIn === before && /before ALPHA, ANDREW went out/.test(__asked.join(' '));
        return { future, early };
      });
      t.ok(r.future, 'a time in the future is refused');
      t.ok(r.early, 'a back-in time before the out-time is refused');

      t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
    });
};
