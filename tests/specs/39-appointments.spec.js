'use strict';
// "I want a section if an inmate has an interview at a certain time or has to be somewhere
// outside of the housing unit at a certain time."
//
// The app already held both ends of this and neither middle. A request ("take him a grievance
// form") waits for the next round, and the asks box is built around waiting -- it counts UP,
// and getting louder the longer something sits is exactly right for it. An escort is the other
// end: by the time it exists the man is already walking, and the tracker's job is only to
// remember he has not come back.
//
// What was missing is the hour in between, which is the hour the whole thing actually fails
// in. Somebody rings the unit at 13:10 to say an investigator will see 4B at 14:30. At 14:15
// the deputy gets up on a round that takes twenty minutes. At 14:35 the investigator -- who
// drove in, who gets one slot, who does not come back -- is stood in the corridor and the man
// is still in his cell.
//
// So this counts DOWN. Everything below follows from that one difference.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// A roster to hang appointments on, and one press of "+ Add".
const ROSTER = `
  currentRoster = [
    { id: 'SO1', cell: '4B', name: "O'BRIEN, CHARLES", tags: [] },
    { id: 'SO2', cell: '5A', name: 'MEDINA, LUIS', tags: [] },
  ];
`;

const add = (page, { who, where, inMins, atMs }) =>
  page.evaluate(async (a) => {
    eval(a.roster);
    const due = a.atMs != null ? a.atMs : Date.now() + a.inMins * 60000;
    const d = new Date(due);
    const pad = (n) => String(n).padStart(2, '0');
    window.__said = [];
    appPrompt = async (m, dv, title) => (title === 'Time Due' ? null : a.who);
    appSelect = async () => a.where;
    appDateTime = async () =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    appConfirm = async () => true;
    appAlert = async (m) => { window.__said.push(m); };
    await addAppointment();
    return {
      list: appointments.map((x) => ({ cell: x.cell, name: x.name, so: x.so, where: x.where,
                                       inMins: Math.round((x.dueMs - Date.now()) / 60000) })),
      events: log.filter((e) => e.type === 'event').map((e) => e.text),
    };
  }, { who, where, inMins: inMins || 0, atMs: atMs == null ? null : atMs, roster: ROSTER });

const box = (page) => page.evaluate(() => {
  renderAppointments();
  const el = document.getElementById('apptBox');
  return {
    shown: el.style.display !== 'none',
    cls: el.className.replace('appt-box', '').trim(),
    title: document.getElementById('apptTitle').textContent,
    rows: document.querySelectorAll('#apptList .appt-row').length,
    rowCls: Array.from(document.querySelectorAll('#apptList .appt-row'))
      .map((r) => r.className.replace('appt-row', '').trim()),
    text: document.getElementById('apptList').textContent.replace(/\s+/g, ' ').trim(),
  };
});

exports.name = 'somewhere to be at a time somebody else set';

exports.run = async (base, t) => {
  // ---- It is not there until there is one --------------------------------------------------
  // Same rule as the asks box, and the deputy has already said the screen is busy enough.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const empty = await box(page);
    t.eq(empty.shown, false, 'an empty list is not a section, it is nothing at all');

    // And the trap that comes with hiding an empty box, which this shipped with twice.
    //
    // First go: the only way to add an appointment was the "+ Add" INSIDE the box, so on a post
    // with nothing on the list there was no way to put the first one in. A section that can
    // only be added to from inside itself does not exist.
    //
    // Second go: a button was added -- at the foot of the actions grid, which on a post
    // computer runs off the bottom of the screen. Measured, it landed at y=892 in an 880px
    // window. It existed, it had a width and a height, and every check below passed, and the
    // deputy still could not see it. "Height greater than nought" is not visibility.
    const wayIn = await page.evaluate(() => {
      const b = document.getElementById('btnAppt');
      if (!b) return { there: false };
      const r = b.getBoundingClientRect();
      return { there: true, text: b.textContent.trim(),
               top: Math.round(r.top), fold: window.innerHeight,
               boxed: r.width > 0 && r.height > 0 && getComputedStyle(b).display !== 'none',
               calls: (b.getAttribute('onclick') || '').includes('addAppointment') };
    });
    t.eq(wayIn.there, true, 'there is a button for this outside the box it fills');
    t.soft(wayIn.boxed, 'and it is drawn', JSON.stringify(wayIn));
    t.soft(wayIn.calls, 'and it opens the add flow', JSON.stringify(wayIn));
    t.soft(/certain time|somewhere/i.test(wayIn.text),
      'named the way the deputy would look for it', wayIn.text);
    t.soft(wayIn.top >= 0 && wayIn.top + 20 < wayIn.fold,
      'and it is ON THE SCREEN without scrolling -- the check that would have caught this',
      JSON.stringify(wayIn));

    const out = await add(page, { who: '4b', where: 'Interview', inMins: 80 });
    t.eq(out.list.length, 1, 'one appointment goes on');
    t.eq(out.list[0].name, "O'BRIEN, CHARLES", 'a cell finds the man in it');
    t.eq(out.list[0].cell, '4B', 'normalised like every other cell in the app');
    t.eq(out.list[0].so, 'SO1', 'and carries his SO number, because the movement sheet wants it');
    t.eq(out.list[0].where, 'Interview', 'with what he has got');
    t.soft(/DUE OUT: O'BRIEN, CHARLES \(4B\) -- Interview at \d\d:\d\d/.test(out.events.join('|')),
      'and the log says who, what and when -- not "appointment added"', out.events.slice(-1)[0]);

    const one = await box(page);
    t.eq(one.shown, true, 'now the section exists');
    t.eq(one.rows, 1, 'with a row on it');
    t.soft(/4B/.test(one.text) && /O'BRIEN/.test(one.text) && /Interview/.test(one.text),
      'naming the cell, the man and what he has got', one.text);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The size that actually matters. The suite's default page is 1280x950, and at 950 tall the
  // button was visible even sitting at the foot of the actions grid -- which is why the spec
  // went green while the deputy was looking at a screen that did not have it on. A post
  // computer is a small window on a shared desk, so this is checked at one.
  await withApp(base, { init: seeded(), viewport: { width: 930, height: 880 } }, async (page) => {
    const seen = await page.evaluate(() => {
      const r = document.getElementById('btnAppt').getBoundingClientRect();
      const esc = document.getElementById('btnEscort').getBoundingClientRect();
      return { top: Math.round(r.top), fold: window.innerHeight, escort: Math.round(esc.top) };
    });
    t.soft(seen.top + 20 < seen.fold,
      'on a post-sized window the way in is still on the screen', JSON.stringify(seen));
    t.soft(seen.top > seen.escort && seen.top - seen.escort < 120,
      'sat with the escort button, because both are about a man leaving the unit -- one now '
      + 'and one at half two', JSON.stringify(seen));
  });

  // ---- It counts down, and that is the entire point -------------------------------------------
  // The asks box counts up, because a request that has waited an hour is the one that gets
  // forgotten. This is the opposite question -- how long have I got -- and answering it with
  // "added 40m ago" is answering a question nobody is asking.
  await withApp(base, { init: seeded() }, async (page) => {
    for (const [mins, want, why] of [
      [80, /in 1h 20m/, 'an hour and twenty out reads as time remaining'],
      [14, /in 14m/, 'so does fourteen minutes'],
      [0, /DUE NOW/, 'the time itself is called out'],
      [-12, /12m LATE/, 'and past it, it says how far past -- that is the number that gets chased'],
    ]) {
      await page.evaluate(() => { appointments = []; });
      await add(page, { who: '4B', where: 'Court', inMins: mins });
      const v = await box(page);
      t.soft(want.test(v.text), why, v.text);
    }

    // The minute itself is not late. A time is typed to the minute, so 14:30 means 14:30:00 --
    // and a deputy who wrote half two and is looking at the clock on the wall at half two must
    // not be told he is a minute behind. 14:31 is the first minute that is.
    const edge = await page.evaluate(() => {
      // secs past the due moment, whatever second of the wall-clock minute it happens to be.
      const at = (secs) => {
        appointments = [{ id: 1, cell: '4B', name: 'X, Y', where: 'Court',
                          dueMs: Date.now() - secs * 1000 }];
        renderAppointments();
        return { text: document.getElementById('apptList').textContent.replace(/\s+/g, ' ').trim(),
                 cls: document.getElementById('apptBox').className.replace('appt-box', '').trim() };
      };
      return { justOn: at(40), nextMinute: at(75) };
    });
    t.soft(/DUE NOW/.test(edge.justOn.text),
      'forty seconds past the time still reads DUE NOW', edge.justOn.text);
    t.soft(/1m LATE/.test(edge.nextMinute.text) && edge.nextMinute.cls === 'late',
      'and the minute after it is late', JSON.stringify(edge.nextMinute));
  });

  // ---- Quiet until it isn't --------------------------------------------------------------------
  // A 14:30 appointment is not news at 09:00. A box that is lit from the moment it appears is a
  // box that means nothing by the time it matters -- the same argument that keeps the post
  // strip grey, applied to the one panel that has a clock in it.
  await withApp(base, { init: seeded() }, async (page) => {
    for (const [mins, cls, why] of [
      [90, '', 'ninety minutes out, the box has no colour at all'],
      [14, 'soon', 'inside twenty minutes it goes amber -- time to be getting him ready'],
      [-3, 'late', 'and past the time it goes red'],
    ]) {
      await page.evaluate(() => { appointments = []; });
      await add(page, { who: '4B', where: 'Court', inMins: mins });
      const v = await box(page);
      t.eq(v.cls, cls, `${why} -- got "${v.cls}"`);
    }

    // One late appointment and one that is hours away: the box shows the worse of the two, and
    // the rows keep their own state so the calm one is not made to look urgent.
    await page.evaluate(() => { appointments = []; });
    await add(page, { who: '4B', where: 'Court', inMins: -5 });
    await add(page, { who: '5A', where: 'Medical', inMins: 200 });
    const both = await box(page);
    t.eq(both.cls, 'late', 'a late one sets the whole box red');
    t.soft(both.rowCls.includes('late') && both.rowCls.includes(''),
      'but the appointment three hours out is still an ordinary row',
      JSON.stringify(both.rowCls));
    t.soft(/SOMEWHERE TO BE \(2\)/.test(both.title), 'and the header counts them', both.title);
  });

  // ---- Soonest first ---------------------------------------------------------------------------
  // Entered in whatever order the phone rang, read in the order they happen.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Court', inMins: 200 });
    await add(page, { who: '5A', where: 'Medical', inMins: 30 });
    const order = await page.evaluate(() => appointments.map((a) => a.where));
    t.soft(JSON.stringify(order) === '["Medical","Court"]',
      'the next one to happen is the top row, whichever was typed first', JSON.stringify(order));
  });

  // ---- SEND is the whole reason it is worth having a section -------------------------------------
  // The app already knows who, where and when. Making the deputy answer the escort flow's four
  // questions again at the exact moment they are trying to get a man moving is how a tool stops
  // being used. And it has to reach the movement sheet, because that sheet is the record.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    await add(page, { who: '4B', where: 'Interview', inMins: 2 });
    const sent = await page.evaluate(async () => {
      appConfirm = async () => true;
      appAlert = async () => {};
      await sendAppointment(appointments[0].id);
      return {
        left: appointments.length,
        escorts: activeEscorts.map((e) => ({ name: e.name, cell: e.cell, so: e.so, dest: e.destination })),
        movement: movementLog.map((m) => ({ name: m.name, cell: m.cell, so: m.so,
                                            dest: m.destination, out: m.timeOut, inTime: m.timeIn,
                                            remarks: m.remarks, linked: m.escortId != null })),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.eq(sent.left, 0, 'the appointment comes off the list the moment he walks');
    t.eq(sent.escorts.length, 1, 'and becomes a real escort, so somebody has to sign him back in');
    t.eq(sent.escorts[0].dest, 'Interview', 'to where the appointment said');
    t.eq(sent.escorts[0].so, 'SO1', 'carrying his SO number across');

    t.eq(sent.movement.length, 1, 'the movement sheet gets its row');
    t.soft(/^\d\d:?\d\d$/.test(String(sent.movement[0].out)), 'with a Time Out',
      String(sent.movement[0].out));
    t.eq(sent.movement[0].inTime, '', 'and no Time In, because he is not back');
    t.eq(sent.movement[0].remarks, '2', 'and the floor count, which court runs do not change');
    t.eq(sent.movement[0].linked, true, 'linked to the escort so signing him in fills the row');

    // Deliberately the same log line a hand-entered escort writes. Whoever reads this back is
    // reading about a man leaving the unit, not about which button somebody pressed.
    t.soft(/ESCORT OUT: O'BRIEN, CHARLES \(4B\) to Interview at \d\d:\d\d/.test(sent.events.join('|')),
      'and the log reads as an escort, because that is what happened', sent.events.slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Saying "not yet" changes nothing at all -- no half-written escort, no orphan movement row.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Court', inMins: 5 });
    const after = await page.evaluate(async () => {
      appConfirm = async () => false;
      appAlert = async () => {};
      await sendAppointment(appointments[0].id);
      return { left: appointments.length, escorts: activeEscorts.length, movement: movementLog.length };
    });
    t.eq(after.left, 1, 'backing out leaves the appointment where it was');
    t.eq(after.escorts, 0, 'with nobody logged out');
    t.eq(after.movement, 0, 'and nothing on the movement sheet');
  });

  // Already out. Pressing SEND twice must not put a man on the sheet twice -- the count on the
  // second row would be wrong and somebody has to sign in a trip that never happened.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Court', inMins: 5 });
    const twice = await page.evaluate(async () => {
      appConfirm = async () => true;
      appAlert = async () => {};
      const id = appointments[0].id;
      activeEscorts.push({ id: 1, name: "O'BRIEN, CHARLES", cell: '4B', destination: 'Court',
                           timeOutMs: Date.now() - 60000 });
      window.__said = [];
      appAlert = async (m) => { window.__said.push(m); };
      await sendAppointment(id);
      return { said: window.__said.join('|'), movement: movementLog.length, escorts: activeEscorts.length };
    });
    t.soft(/already logged as off the unit/.test(twice.said),
      'a man already out is said so rather than sent twice', twice.said);
    t.eq(twice.movement, 0, 'and does not get a second movement row');
    t.eq(twice.escorts, 1, 'or a second escort');
  });

  // ---- Not everything ends in an escort ----------------------------------------------------------
  // An investigator comes to the unit. A video arraignment happens on the dayroom screen. A
  // visit is cancelled from the other end. DONE has to exist or those rows never come off.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '5A', where: 'Video Arraignment', inMins: 10 });
    const done = await page.evaluate(async () => {
      appConfirm = async () => true;
      await doneAppointment(appointments[0].id);
      return { left: appointments.length, escorts: activeEscorts.length, movement: movementLog.length,
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });
    t.eq(done.left, 0, 'it comes off the list');
    t.eq(done.escorts, 0, 'without inventing an escort for somebody who never left the unit');
    t.eq(done.movement, 0, 'or a movement row');
    t.soft(/DUE OUT SORTED: MEDINA, LUIS \(5A\) -- Video Arraignment/.test(done.events.join('|')),
      'and the log says it was dealt with', done.events.slice(-1)[0]);
  });

  // ---- Times move all day ------------------------------------------------------------------------
  // Court runs late, the investigator turns up early, the video slot gets swapped. Re-entering
  // the whole appointment to change one number is how a list ends up out of date, so the time
  // on the row is a button.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Court', inMins: 20 });
    const moved = await page.evaluate(async () => {
      const d = new Date(Date.now() + 95 * 60000);
      const pad = (n) => String(n).padStart(2, '0');
      appDateTime = async () =>
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      appAlert = async () => {};
      await editApptTime(appointments[0].id);
      renderAppointments();
      return {
        inMins: Math.round((appointments[0].dueMs - Date.now()) / 60000),
        cls: document.getElementById('apptBox').className.replace('appt-box', '').trim(),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(moved.inMins >= 94 && moved.inMins <= 96, 'the time moves', String(moved.inMins));
    t.eq(moved.cls, '', 'and an appointment put back an hour and a half stops being amber');
    t.soft(/DUE OUT MOVED: O'BRIEN, CHARLES \(4B\) -- Court moved from \d\d:\d\d to \d\d:\d\d/
      .test(moved.events.join('|')),
      'with both times on the log, because "who changed it and from what" is the question asked '
      + 'when somebody misses it', moved.events.slice(-1)[0]);
  });

  // ---- It survives the shift, and it survives the app being closed --------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Interview', inMins: 90 });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderAppointments === 'function');
    const back = await box(page);
    t.eq(back.rows, 1, 'still there after the app is closed and reopened');
    t.soft(/Interview/.test(back.text), 'with what he has got intact', back.text);

    // And the next deputy hears about it, which is the only way an appointment set on one
    // shift is kept by the next.
    const said = await page.evaluate(async () => {
      let seen = '';
      appConfirm = async (m) => { seen = m; return false; };
      appAlert = async () => {};
      await saveHandoff(false);
      return seen;
    });
    t.soft(/next deputy is taking on/.test(said), 'the relief check lists what is carried', said);
    t.soft(/O'BRIEN, CHARLES \(4B\) is due at Interview \d\d:\d\d/.test(said),
      'and an appointment is one of the things being carried', said);
  });

  // Yesterday's 14:30 has happened or been chased by somebody else. Leaving it on makes the
  // list a thing people scroll past, which is the one thing it cannot become.
  await withApp(base, {
    init: seeded(`localStorage.setItem('jail_appointments', JSON.stringify([
      { id: 1, cell: '4B', name: 'OLD, ONE', so: 'SO1', where: 'Court',
        dueMs: Date.now() - 30 * 3600000 },
      { id: 2, cell: '5A', name: 'TODAY, TWO', so: 'SO2', where: 'Medical',
        dueMs: Date.now() + 40 * 60000 }
    ]));`),
  }, async (page) => {
    const kept = await page.evaluate(() => appointments.map((a) => a.name));
    t.soft(JSON.stringify(kept) === '["TODAY, TWO"]',
      'a day-old appointment is dropped on open and today\'s is not', JSON.stringify(kept));
  });

  // ---- Off the count, off the list -----------------------------------------------------------------
  // A row naming a man who was released three hours ago is how a list loses its authority.
  await withApp(base, { init: seeded() }, async (page) => {
    await add(page, { who: '4B', where: 'Court', inMins: 120 });
    await add(page, { who: '5A', where: 'Medical', inMins: 60 });
    const after = await page.evaluate(async () => {
      appConfirm = async () => false;      // no cleaning, no movement note
      appPrompt = async () => null;
      appAlert = async () => {};
      await deleteInmate(0);               // 4B comes off the count
      return { left: appointments.map((a) => a.cell),
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });
    t.soft(JSON.stringify(after.left) === '["5A"]',
      'the released man\'s appointment goes with him and nobody else\'s does',
      JSON.stringify(after.left));
    t.soft(/DUE OUT CANCELLED: O'BRIEN, CHARLES \(4B\) -- Court/.test(after.events.join('|')),
      'and it is written down rather than vanishing, because somebody is expecting him',
      after.events.join('|'));
  });

  // A move within the unit takes the appointment with it. Everything else tracked by cell --
  // rec, lockdowns, sharps, requests -- already follows the man, and an appointment left on the
  // old cell is one that SEND would then log against a cell he is not in.
  await withApp(base, { init: seeded() }, async (page) => {
    const moved = await page.evaluate(async (roster) => {
      eval(roster);
      appointments = [{ id: 1, cell: '4B', name: "O'BRIEN, CHARLES", so: 'SO1', where: 'Court',
                        dueMs: Date.now() + 60 * 60000 }];
      appPrompt = async () => '6C';
      appSelect = async () => '6C';
      appConfirm = async () => false;
      appAlert = async () => {};
      await moveInmateCell('4B');
      return appointments.map((a) => a.cell);
    }, ROSTER);
    t.soft(JSON.stringify(moved) === '["6C"]',
      'a man moved to another cell takes his appointment with him', JSON.stringify(moved));
  });

  // ---- The noise it makes --------------------------------------------------------------------------
  // Twice, not continuously. A continuous alarm is what an overdue ROUND sounds like, and two
  // continuous alarms that mean different things is one alarm nobody can act on. And it must
  // not touch the round alarm's cadence on the way past -- borrowing maybeAlarm would have an
  // appointment silence the round, which is the one thing on this screen that can never get
  // quieter than it was.
  await withApp(base, { init: seeded() }, async (page) => {
    const heard = await page.evaluate(async (roster) => {
      eval(roster);
      const tones = [];
      playTone = (k) => tones.push(k);
      const a = { id: 7, cell: '4B', name: "O'BRIEN, CHARLES", so: 'SO1', where: 'Court',
                  dueMs: Date.now() + 90 * 60000 };
      appointments = [a]; apptNoted = {};

      checkAppointments();                                   // 90 minutes out
      const quiet = tones.length;

      a.dueMs = Date.now() + 12 * 60000;                     // into the warning window
      checkAppointments();
      const warned = tones.slice();
      checkAppointments(); checkAppointments();              // ticks keep coming
      const afterTicks = tones.length;

      a.dueMs = Date.now() - 60000;                          // the time has gone past
      checkAppointments();
      const late = tones.length;
      checkAppointments();                                   // a second later
      const nagged = tones.length;

      // Meanwhile the round alarm's own state is untouched.
      lastToneKind = 'warning'; lastToneMs = Date.now();
      const before = { kind: lastToneKind, at: lastToneMs };
      apptNoted = {};
      checkAppointments();
      return { quiet, warned, afterTicks, late, nagged,
               roundKind: lastToneKind === before.kind, roundAt: lastToneMs === before.at,
               tones };
    }, ROSTER);

    t.eq(heard.quiet, 0, 'an appointment ninety minutes out makes no noise');
    t.soft(JSON.stringify(heard.warned) === '["warning"]',
      'coming into the last twenty minutes sounds the warning tone once', JSON.stringify(heard.warned));
    t.eq(heard.afterTicks, 1, 'and does not sound again on every tick that follows');
    t.eq(heard.late, 2, 'the time going past sounds the overdue tone');
    t.eq(heard.nagged, 2, 'once, not once a second');
    t.soft(heard.tones[1] === 'overdue', 'and it is the overdue tone, not the warning one again',
      JSON.stringify(heard.tones));
    t.soft(heard.roundKind && heard.roundAt,
      'and none of it disturbs the round alarm\'s own cadence',
      JSON.stringify({ kind: heard.roundKind, at: heard.roundAt }));
  });

  // Put back out of range and it is armed again -- a time moved forward two hours and then
  // moved back to twenty minutes has to warn a second time.
  await withApp(base, { init: seeded() }, async (page) => {
    const again = await page.evaluate(() => {
      const tones = [];
      playTone = (k) => tones.push(k);
      const a = { id: 7, cell: '4B', name: 'X, Y', so: 'SO1', where: 'Court',
                  dueMs: Date.now() + 10 * 60000 };
      appointments = [a]; apptNoted = {};
      checkAppointments();
      a.dueMs = Date.now() + 120 * 60000;   // pushed back
      checkAppointments();
      a.dueMs = Date.now() + 10 * 60000;    // and brought forward again
      checkAppointments();
      return tones;
    });
    t.soft(JSON.stringify(again) === '["warning","warning"]',
      'a time pushed back and brought forward warns again -- the first warning was about a time '
      + 'that no longer exists', JSON.stringify(again));
  });

  // ---- On the one line under the clock -------------------------------------------------------------
  // The strip is about the next hour, and a time is the one thing on it that can be acted on
  // without opening anything. Only the soonest: the second appointment is never the one missed.
  await withApp(base, { init: seeded() }, async (page) => {
    const strip = await page.evaluate((roster) => {
      eval(roster);
      document.getElementById('postInput').value = 'E5';
      const read = () => {
        renderPostStrip();
        const el = document.getElementById('postStrip');
        return {
          text: el.textContent.replace(/\s+/g, ' ').trim(),
          part: Array.from(el.querySelectorAll('.ps'))
            .map((s) => ({ t: s.textContent.trim(), cls: s.className.replace('ps', '').trim() }))
            .find((p) => /due out/.test(p.t)),
        };
      };
      const out = {};
      appointments = [];
      out.none = read();
      appointments = [{ id: 1, cell: '4B', name: 'X, Y', where: 'Court', dueMs: Date.now() + 180 * 60000 },
                      { id: 2, cell: '5A', name: 'A, B', where: 'Medical', dueMs: Date.now() + 95 * 60000 }];
      out.calm = read();
      appointments[1].dueMs = Date.now() + 9 * 60000;
      out.soon = read();
      appointments[1].dueMs = Date.now() - 9 * 60000;
      out.late = read();
      return out;
    }, ROSTER);

    t.soft(!/due out/.test(strip.none.text), 'nothing on the strip when there is nothing on',
      strip.none.text);
    t.soft(strip.calm.part && strip.calm.part.cls === '',
      'an appointment an hour and a half out is on the line but not lit',
      JSON.stringify(strip.calm.part));
    t.soft(strip.soon.part && strip.soon.part.cls === 'warn',
      'nine minutes out is amber', JSON.stringify(strip.soon.part));
    t.soft(strip.late.part && strip.late.part.cls === 'bad',
      'and past the time it is red', JSON.stringify(strip.late.part));
    t.soft(/due out \d\d:\d\d/.test(strip.soon.text),
      'given as a time, which is what you act on -- not as a count', strip.soon.text);
  });

  // ---- A time set for tomorrow ---------------------------------------------------------------------
  // A court run arranged the night before is a real thing, and a bare "07:30" on a list read at
  // 22:00 is read as half an hour ago.
  await withApp(base, { init: seeded() }, async (page) => {
    const dated = await page.evaluate((roster) => {
      eval(roster);
      // More than a whole day out, so it lands on another date whatever the hour the suite is
      // run at. Twenty hours does not: at half three in the morning, now + 20h is still today.
      const d = new Date(Date.now() + 30 * 3600000);
      appointments = [{ id: 1, cell: '4B', name: 'X, Y', where: 'Court', dueMs: d.getTime() }];
      renderAppointments();
      return document.getElementById('apptList').textContent.replace(/\s+/g, ' ').trim();
    }, ROSTER);
    t.soft(/\d\d:\d\d \d{1,2}\/\d{1,2}/.test(dated),
      'a time that is not today carries its date', dated);
  });

  // ---- Backing out of the add flow leaves nothing behind ---------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const nothing = await page.evaluate(async (roster) => {
      eval(roster);
      const out = [];
      for (const stop of ['who', 'where', 'when']) {
        appointments = [];
        appPrompt = async (m, dv, title) => (stop === 'who' ? null : '4B');
        appSelect = async () => (stop === 'where' ? null : 'Court');
        appDateTime = async () => (stop === 'when' ? null : new Date().toISOString().slice(0, 16));
        appConfirm = async () => true;
        appAlert = async () => {};
        await addAppointment();
        out.push(appointments.length);
      }
      return out;
    }, ROSTER);
    t.soft(JSON.stringify(nothing) === '[0,0,0]',
      'cancelling at any step of the add writes nothing', JSON.stringify(nothing));
  });

  // ---- It does not repaint once a second -------------------------------------------------------------
  // Rendered off tick(), and it sits in the corner the deputy is looking at when they get up.
  await withApp(base, { init: seeded() }, async (page) => {
    const churn = await page.evaluate(async (roster) => {
      eval(roster);
      appointments = [{ id: 1, cell: '4B', name: 'X, Y', where: 'Court', dueMs: Date.now() + 90 * 60000 }];
      renderAppointments();
      let writes = 0;
      const obs = new MutationObserver(() => { writes++; });
      obs.observe(document.getElementById('apptList'), { childList: true, subtree: true, characterData: true });
      for (let i = 0; i < 30; i++) renderAppointments();
      await new Promise((r) => setTimeout(r, 50));
      obs.disconnect();
      return writes;
    }, ROSTER);
    t.eq(churn, 0, `an unchanged list is not rewritten -- got ${churn} DOM writes in 30 renders`);
  });
};
