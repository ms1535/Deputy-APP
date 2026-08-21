'use strict';
// "I don't see a way to edit someone's rec time, if they happen to lock down while we are on
//  the floor doing something and can't get back to the computer right away."
//
// The out-time has been correctable for a long time, and for exactly this reason: you send
// somebody out at the door and record it when you next sit down. The back-in time had the same
// problem and no answer at all. SECURE and LOCK DOWN both stamp the clock at the moment they
// are pressed, and on this post that is when the deputy reached the computer -- not when the
// man went in.
//
// Lock him down at 09:12, get back to the desk at 09:40, and the rec sheet says he had another
// twenty-eight minutes of rec he never got. That sheet is the one handed in, and it is the
// record of whether a man got his hour. Wrong in this direction is a grievance; wrong the other
// way is a deputy explaining why the sheet says something that did not happen.
//
// And the reason it could not be fixed: the moment he is secured he comes off the rec tracker
// entirely, so there was nothing left on the screen to correct.

const { withApp } = require('../lib');

const seeded = `localStorage.setItem('jail_inventory_done','skip');`;

const ROSTER = `
  currentRoster = [
    { id: 'SO1', cell: '1A', name: 'DOE, JOHN', tags: [] },
    { id: 'SO2', cell: '2B', name: 'ROE, RICHARD', tags: [] },
  ];
  saveRosterData(); filterRoster();
`;

const panel = (page) => page.evaluate(() => {
  renderRecTracker();
  const group = document.getElementById('recDoneGroup');
  return {
    shown: group.style.display !== 'none',
    label: document.getElementById('recDoneLabel').textContent,
    rows: document.querySelectorAll('#recDoneList .item-row').length,
    text: document.getElementById('recDoneList').textContent.replace(/\s+/g, ' ').trim(),
  };
});

const edit = (page, cell, typed) => page.evaluate(async (a) => {
  window.__said = [];
  appPrompt = async (m) => { window.__said.push(m); return a.typed; };
  appAlert = async (m) => { window.__said.push('ALERT: ' + m); };
  await editRecEndTime(a.cell);
  return {
    said: window.__said,
    row: recRoundLog[a.cell],
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, { cell, typed });

exports.name = 'the time somebody actually went back in from rec';

exports.run = async (base, t) => {
  // ---- Locked down on the floor, recorded at the desk ---------------------------------------
  // The case as described. He goes in at 09:12; the deputy gets to the computer at 09:40.
  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const after = await page.evaluate(async () => {
      appConfirm = async () => true;
      appSelect = async () => 'Behaviour';
      appPrompt = async () => 'behaviour';
      appAlert = async () => {};
      sendToRec('1A', 'DOE, JOHN');
      // Out at 07:50, and the tracker is told so the way the deputy would.
      recRoundLog['1A'].timeOut = '0750';
      activeRec[0].startTime = Date.now() - 110 * 60000;
      await lockDownFromRec(0);
      return { onTracker: activeRec.length, row: recRoundLog['1A'] };
    });
    t.eq(after.onTracker, 0, 'locking him down takes him off the rec tracker');
    t.soft(!!after.row && !!after.row.timeIn,
      'and stamps a back-in time on the sheet', JSON.stringify(after.row));

    // Which is the whole problem: he is gone from the screen and the time is the desk's.
    const p = await panel(page);
    t.soft(p.shown, 'so finished rec is listed on its own, or there is nothing to correct',
      JSON.stringify(p));
    t.eq(p.rows, 1, 'one row');
    t.soft(/DOE, JOHN/.test(p.text) && /out 0750/.test(p.text),
      'naming him and when he went out', p.text);
    t.soft(/mins/.test(p.text), 'and how long that makes it', p.text);

    const out = await edit(page, '1A', '0912');
    t.eq(out.row.timeIn, '0912', 'the back-in time can be set to when he actually went in');
    t.soft(/REC BACK-IN TIME EDITED: DOE, JOHN \(1A\) \d{4} → 0912/.test(out.events.join('|')),
      'and the log carries what it said and what it says now, like a round put in wrong',
      out.events.slice(-1)[0]);
    t.soft(/out 0750, 82 mins/.test(out.events.join('|')),
      'with the rec that actually gives him, which is the number the sheet is about',
      out.events.slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Same for an ordinary SECURE ------------------------------------------------------------
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(async () => {
      appConfirm = async () => true; appAlert = async () => {};
      sendToRec('1A', 'DOE, JOHN');
      recRoundLog['1A'].timeOut = '1300';
      await returnFromRec(0);
    });
    const out = await edit(page, '1A', '1405');
    t.eq(out.row.timeIn, '1405', 'a man secured at the door is correctable too');
    t.soft(/65 mins/.test(out.events.join('|')), 'and the length follows the correction',
      out.events.slice(-1)[0]);
  });

  // ---- Written the way it is written on paper ---------------------------------------------------
  // The out-time edit already takes 0750, 750, 07:50 and 7:50, because nobody writes the colon.
  // This is the same reader, so it has to take the same things.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    for (const [typed, want] of [['0912', '0912'], ['912', '0912'], ['09:12', '0912'],
                                 ['9:12', '0912']]) {
      await page.evaluate(() => {
        recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null, timeOut: '0750', timeIn: '0940' };
      });
      const out = await edit(page, '1A', typed);
      t.eq(out.row.timeIn, want, `"${typed}" is read as ${want}`);
    }
  });

  // ---- What it refuses --------------------------------------------------------------------------
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const seed = () => page.evaluate(() => {
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null, timeOut: '0750', timeIn: '0940' };
    });

    await seed();
    const back = await edit(page, '1A', '0730');
    t.eq(back.row.timeIn, '0940', 'going back in before he came out is refused');
    t.soft(/before he went out at 0750/.test(back.said.join('|')),
      'and it says why, with the out-time in it', back.said.join('|'));

    await seed();
    const junk = await edit(page, '1A', '99:99');
    t.eq(junk.row.timeIn, '0940', 'nonsense is refused rather than rolled into another day');
    t.soft(/isn't a time the sheet can use/.test(junk.said.join('|')),
      'in the same words the out-time edit uses', junk.said.join('|'));

    await seed();
    const none = await edit(page, '1A', null);
    t.eq(none.row.timeIn, '0940', 'backing out changes nothing');
    const quiet = await page.evaluate(() =>
      log.filter((e) => /REC BACK-IN/.test(e.text || '')).length);
    t.eq(quiet, 0, 'and writes nothing to the log');
  });

  // ---- Only rec that actually happened ------------------------------------------------------------
  // Rows carrying a reason are the exceptions -- lost rec, locked down early, refused. They have
  // X in both columns because there is no rec to time, and offering to edit an X invites
  // somebody to put a time on a man who never came out.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      // Just back in, so it is inside the correction window and genuinely on the list.
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null,
                            timeOut: fmtHHMM(new Date(Date.now() - 65 * 60000)),
                            timeIn: fmtHHMM(new Date(Date.now() - 5 * 60000)) };
      recRoundLog['2B'] = { name: 'ROE, RICHARD', reason: 'Inmate in Disciplinary Segregation',
                            timeOut: 'X', timeIn: 'X' };
    });
    const p = await panel(page);
    t.eq(p.rows, 1, 'an X row is not offered for editing');
    t.soft(/DOE, JOHN/.test(p.text) && !/ROE, RICHARD/.test(p.text),
      'only the man who actually had rec is on the list', p.text);
  });

  // Still out: he is on the tracker with the EDIT that fixes his out-time, and there is no
  // back-in time yet to correct.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      appConfirm = async () => true; appAlert = async () => {};
      sendToRec('1A', 'DOE, JOHN');
    });
    const p = await panel(page);
    t.soft(!p.shown, 'somebody still out for rec is not on the finished list', JSON.stringify(p));
  });

  // Nothing at all: the section is not on the screen.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const p = await panel(page);
    t.soft(!p.shown, 'and with no rec finished it takes up no room', JSON.stringify(p));
  });

  // ---- It does not turn into the whole unit sat on the screen ----------------------------------
  // "It seems silly to sit there after it's been corrected." A list that only grows is the
  // whole unit by teatime, and a list nobody can finish reading is a list nobody reads. So it
  // carries what is still worth correcting and nothing else.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const now = await page.evaluate(() => fmtHHMM(new Date()));
    const ago = (mins) => page.evaluate((m) => {
      const d = new Date(Date.now() - m * 60000);
      return fmtHHMM(d);
    }, mins);

    // One that has just come in, one from three hours ago.
    await page.evaluate(async (t) => {
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null, timeOut: t.freshOut, timeIn: t.fresh };
      recRoundLog['2B'] = { name: 'ROE, RICHARD', reason: null, timeOut: t.oldOut, timeIn: t.old };
    }, { fresh: await ago(5), freshOut: await ago(65),
         old: await ago(180), oldOut: await ago(240) });

    const p = await panel(page);
    t.eq(p.rows, 1, 'only the one that just came in is listed');
    t.soft(/DOE, JOHN/.test(p.text) && !/ROE, RICHARD/.test(p.text),
      'three hours later there is nothing left to correct in the moment', p.text);
    t.soft(/Just Back In/.test(p.label),
      'and it is named for what it is rather than a running list of the day', p.label);

    // Correcting one takes it off, which is the bit that was asked for. The corrected time is
    // relative too, so it stays a sane length against the out-time at any hour.
    await edit(page, '1A', await ago(35));
    const after = await panel(page);
    t.soft(!after.shown, 'a corrected row comes off, and the section goes with it',
      JSON.stringify(after));
    const want = await ago(35);
    t.soft(await page.evaluate((w) => recRoundLog['1A'].timeIn === w, want),
      'while the correction itself stands', want);
    t.soft(String(now).length === 4, 'sanity: times are HHMM', now);
  });

  // Setting it to the time it already said still counts as dealt with -- you looked, it was
  // right, and being asked again is the app forgetting you answered.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    // Both times relative to now, so the pair stays a plausible hour of rec whatever time of
    // day the suite runs at -- a fixed 0750 against a back-in time near midnight is twelve
    // hours of rec and gets refused, which is right but is not what this check is about.
    await page.evaluate(async () => {
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null,
                            timeOut: fmtHHMM(new Date(Date.now() - 65 * 60000)),
                            timeIn: fmtHHMM(new Date(Date.now() - 5 * 60000)) };
    });
    const same = await page.evaluate(() => recRoundLog['1A'].timeIn);
    await edit(page, '1A', same);
    const after = await panel(page);
    t.soft(!after.shown, 'confirming the time it already had takes it off too',
      JSON.stringify(after));
    t.eq(await page.evaluate(() => recRoundLog['1A'].timeIn), same, 'and changes nothing');
  });

  // ---- Nothing is a dead end -----------------------------------------------------------------
  // Spotting a wrong time at the end of the shift is rarer but real, and it used to be
  // impossible. The whole day is reachable from the rec sheet controls it is about.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const hidden = await page.evaluate(() => {
      renderRecTracker();
      return document.getElementById('recFixOlderBtn').style.display;
    });
    t.eq(hidden, 'none', 'with no rec finished, no way in is offered either');

    await page.evaluate(() => {
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null, timeOut: '0600', timeIn: '0700',
                            timeInFixed: true };
      renderRecTracker();
    });
    const shown = await page.evaluate(() =>
      document.getElementById('recFixOlderBtn').style.display);
    t.soft(shown !== 'none',
      'but an already-corrected row from this morning is still reachable -- a correction can '
      + 'itself be typed wrong', shown);

    const out = await page.evaluate(async () => {
      const seen = [];
      appSelect = async (m, o, title) => { seen.push({ title, labels: o.map((x) => x.label) }); return o[0].value; };
      appPrompt = async () => '0645';
      appAlert = async () => {};
      await correctOlderRecTime();
      return { seen, timeIn: recRoundLog['1A'].timeIn };
    });
    t.soft(/out 0600, in 0700/.test((out.seen[0] || { labels: [] }).labels.join('|')),
      'the picker shows both times so the right row can be found', JSON.stringify(out.seen));
    t.eq(out.timeIn, '0645', 'and it corrects the one picked');
  });

  // ---- It reaches the sheet, which is the entire point ----------------------------------------------
  // Correcting the tracker and leaving the sheet alone is the bug the out-time edit already had
  // once. The sheet is the part that gets handed in.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      recRoundLog['1A'] = { name: 'DOE, JOHN', reason: null, timeOut: '0750', timeIn: '0940' };
    });
    await edit(page, '1A', '0912');
    const kept = await page.evaluate(async () => {
      const before = JSON.parse(storageGet('jail_rec_round_log') || '{}');
      return { stored: before['1A'] && before['1A'].timeIn };
    });
    t.eq(kept.stored, '0912', 'the corrected time is what gets saved, not just drawn');

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderRecTracker === 'function');
    const after = await page.evaluate(() => recRoundLog['1A'].timeIn);
    t.eq(after, '0912', 'and it survives the app being closed and reopened');
  });

  // ---- Rec that ran over midnight ---------------------------------------------------------------------
  // Third shift does not run rec, but the sheet is a day's business and the arithmetic should
  // not produce a negative number if it ever sees one.
  await withApp(base, { init: seeded }, async (page) => {
    const mins = await page.evaluate(() => [
      recMinutesBetween('0750', '0912'),
      recMinutesBetween('2330', '0020'),
      recMinutesBetween('X', '0912'),
    ]);
    t.eq(mins[0], 82, 'an ordinary rec is counted straight');
    t.eq(mins[1], 50, 'one crossing midnight is counted forwards, not as minus a day');
    t.eq(mins[2], null, 'and an X is not arithmetic at all');
  });
};
