'use strict';
// "A guy didn't return from court yesterday before my shift, nobody else used the app until I
//  came in today, so it still looked like he was out to court. I put him back, but he continues
//  to show on today's movement sheet when he shouldn't be there."
//
// At the sheet's rollover, everybody still listed as out gets a row on the new sheet so the
// return can be written in (reseedEscortRows) -- right for a man still out overnight, wrong for
// one who came back on the last shift and was never marked. Only the deputy knows which, so
// RETURNED on a carried-over row asks. "Before this shift" puts him back and takes the line off
// this shift's sheet; "during this shift" works as before. A line already completed the wrong
// way can be taken off from Fix a time on the movement sheet. The names are invented.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

// A shift that started two hours ago and runs eight, whatever the clock says.
const SETUP = () => {
  const p = (n) => String(n).padStart(2, '0');
  const hm = (ms) => { const d = new Date(ms); return p(d.getHours()) + ':' + p(d.getMinutes()); };
  document.getElementById('shiftStartInput').value = hm(Date.now() - 2 * 3600000);
  document.getElementById('shiftEndInput').value = hm(Date.now() + 6 * 3600000);
  window.__asked = [];
  window.__answers = [];
  const next = (kind, msg) => { __asked.push(kind + ': ' + msg); return __answers.length ? __answers.shift() : null; };
  appSelect = async (msg) => next('select', msg);
  appDateTime = async (msg) => next('when', msg);
  appAlert = async (msg) => { __asked.push('alert: ' + msg); };
  appConfirm = async () => true;
  currentRoster = [{ id: '0441001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
                   { id: '0441002', cell: '1B', name: 'BRAVO, BEN', tags: [] }];
  saveRosterData();
  window.__out = (name, cell, minsAgo) => {
    const id = Date.now() + Math.floor(Math.random() * 1e6);
    const outMs = Date.now() - minsAgo * 60000;
    activeEscorts.push({ id, name, cell, destination: 'Court', timeOutMs: outMs });
    saveActiveEscorts();
    const row = { timeIn: '', timeOut: fmtHHMM(new Date(outMs)), outMs, destination: 'Court', name, cell,
                  so: '', remarks: '2', escortId: id };
    movementLog.push(row);
    saveMovementLog();
    return id;
  };
};

exports.name = 'a court trip carried over from an earlier shift';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    await page.evaluate(SETUP);

    // ---- Came back before this shift, never marked --------------------------------------------
    // Out yesterday (26 hours ago): carried over, told apart by its
    // out-time being before this shift began.
    let r = await page.evaluate(async () => {
      const id = __out('ALPHA, ANDREW', '1A', 26 * 60);
      __asked = []; __answers.push('before');
      await returnEscort(id);
      return { asked: __asked.join(' | '), stillOut: activeEscorts.some((e) => e.id === id),
        onSheet: movementLog.some((m) => m.escortId === id), line: log[log.length - 1].text };
    });
    t.ok(/since .* -- from before this shift/.test(r.asked) && /Did ALPHA, ANDREW come back during this shift\?/.test(r.asked),
      'RETURNED on a man out since before the shift asks whether he came back during it', r.asked);
    t.ok(!/when:/.test(r.asked), 'and "before this shift" does not ask for a time on this sheet');
    t.eq(r.stillOut, false, 'he is back on the unit');
    t.eq(r.onSheet, false, "and the line is off this shift's movement sheet");
    t.ok(/^ESCORT RETURN RECORDED LATE: ALPHA, ANDREW \(1A\) from Court -- came back before this shift/.test(r.line),
      'the shift log says the return was recorded late', r.line);

    // ---- Came back during this shift: as before ------------------------------------------------
    r = await page.evaluate(async () => {
      const id = __out('BRAVO, BEN', '1B', 20 * 60);
      __asked = []; __answers.push('this', null);
      const d = new Date(Date.now() - 30 * 60000), p = (n) => String(n).padStart(2, '0');
      __answers[1] = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
      await returnEscort(id);
      const row = movementLog.find((m) => m.escortId === id);
      return { asked: __asked.join(' | '), stillOut: activeEscorts.some((e) => e.id === id), timeIn: row && row.timeIn,
        want: fmtHHMM(d) };
    });
    t.ok(/during this shift\?/.test(r.asked) && /when: When did BRAVO, BEN come back/.test(r.asked),
      '"during this shift" goes on to ask the time, as before', r.asked);
    t.ok(!r.stillOut && r.timeIn === r.want, 'and the line stays on the sheet with that time', JSON.stringify(r));

    // ---- Closing the question changes nothing --------------------------------------------------
    r = await page.evaluate(async () => {
      const id = __out('ALPHA, ANDREW', '1A', 26 * 60);
      __answers.length = 0;
      await returnEscort(id);
      const out = { stillOut: activeEscorts.some((e) => e.id === id), onSheet: movementLog.some((m) => m.escortId === id) };
      activeEscorts = activeEscorts.filter((e) => e.id !== id); saveActiveEscorts();
      movementLog = movementLog.filter((m) => m.escortId !== id); saveMovementLog();
      return out;
    });
    t.ok(r.stillOut && r.onSheet, 'closing the question leaves him out and the line where it was', JSON.stringify(r));

    // ---- An ordinary trip on this shift is not asked about -------------------------------------
    r = await page.evaluate(async () => {
      const id = __out('BRAVO, BEN', '1B', 40);
      __asked = []; __answers.push(null);
      await returnEscort(id);
      return __asked.join(' | ');
    });
    t.ok(!/before this shift/.test(r) && /^when: When did BRAVO, BEN come back/.test(r), 'a trip that started on this shift returns as before', r);

    // ---- Already put back the old way: the line can be taken off -------------------------------
    // What happened on the post: he was returned with today's time, so the old trip sat on
    // today's sheet with an in-time.
    r = await page.evaluate(async () => {
      const id = __out('ALPHA, ANDREW', '1A', 26 * 60);
      const row = movementLog.find((m) => m.escortId === id);
      activeEscorts = activeEscorts.filter((e) => e.id !== id); saveActiveEscorts();
      row.timeIn = fmtHHMM(new Date()); row.inMs = Date.now(); saveMovementLog();
      const i = movementLog.indexOf(row);
      __asked = []; __answers.push(String(i), 'remove');
      await correctMovementTime();
      return { asked: __asked.join(' | '), onSheet: movementLog.includes(row), line: log[log.length - 1].text };
    });
    t.ok(/Take this line off this shift's sheet/.test(r.asked) || /before this shift/.test(r.asked),
      'Fix a time offers to take a carried-over line off this shift\'s sheet', r.asked);
    t.eq(r.onSheet, false, 'and it comes off');
    t.ok(/^MOVEMENT LINE REMOVED: ALPHA, ANDREW \(1A\) Court -- came back before this shift/.test(r.line),
      'with a line in the shift log', r.line);

    // ---- Carried over is judged by the time, not by how the row got there ----------------------
    // The rollover's put-back also runs on every load, so a row put back for somebody who went out
    // on THIS shift (after a restore, say) is not asked about.
    r = await page.evaluate(() => {
      const old = Date.now() + 7, now = Date.now() + 8;
      activeEscorts.push({ id: old, name: 'BRAVO, BEN', cell: '1B', destination: 'Hospital', timeOutMs: Date.now() - 30 * 3600000 },
                         { id: now, name: 'ALPHA, ANDREW', cell: '1A', destination: 'Court', timeOutMs: Date.now() - 30 * 60000 });
      movementLog = [];
      reseedEscortRows();
      return [old, now].map((id) => carriedOverRow(movementLog.find((m) => m.escortId === id)));
    });
    t.eq(JSON.stringify(r), JSON.stringify([true, false]),
      'a put-back row is carried over only when he went out before this shift began');

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
