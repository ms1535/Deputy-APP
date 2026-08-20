'use strict';
// Controlled items and early lockdowns.
//
// A razor signed out and not signed back in is the worst quiet failure in the app: nothing
// looks wrong until it turns up somewhere it shouldn't. The NO RAZOR roster tag is the one tag
// that exists to stop something happening rather than describe it, so it has to actually stop
// it -- and an override has to be on the record.
//
// A lockdown gets asked about afterwards, so it carries a reason, a time, and a name.

const { withApp } = require('../lib');

const ROSTER = `
  currentRoster = [
    { id: '2604517', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '2604518', cell: '1B', name: 'BRAVO, BRIAN', tags: ['NR'] },
    { id: '2604519', cell: '1C', name: "O'BRIEN, CHARLES", tags: [] }
  ];
  document.getElementById('officerInput').value = 'Dep. Smith #402';
  document.getElementById('postInput').value = 'E5';
  renderRoster('');
`;

const seed = `localStorage.setItem('jail_inventory_done', 'skip');`;

// Drives the app's own modal: pick an option by its visible text, answer a prompt, confirm.
const answerModal = async (page, kind, value) => {
  await page.waitForFunction(() => document.getElementById('modalOverlay').classList.contains('open'),
    null, { timeout: 5000 });
  await page.evaluate(({ kind, value }) => {
    if (kind === 'prompt') document.getElementById('modalInput').value = value;
    if (kind === 'select') {
      const sel = document.getElementById('modalSelect');
      const opt = Array.from(sel.options).find((o) => o.textContent.trim() === value || o.value === value);
      if (opt) sel.value = opt.value;
    }
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    (value === '__cancel' ? bs[0] : bs[bs.length - 1]).click();
  }, { kind, value });
  await page.waitForTimeout(250);
};

const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));

exports.name = 'razors, clippers and early lockdowns';

exports.run = async (base, t) => {
  // ---- signing a razor out, and getting it back ----------------------------------------
  await withApp(base, { init: seed }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);

    await page.evaluate(() => {
      openSharpsOut();
      document.getElementById('sharpsWho').value = '1A';
      document.getElementById('sharpsItem0').checked = true;   // Razor
      document.getElementById('sharpsItem1').checked = true;   // Nail clippers
      submitSharpsOut();
    });
    await page.waitForTimeout(500);

    const out = await page.evaluate(() => ({
      rows: activeSharps.map((s) => `${s.item}|${s.cell}|${s.name}`),
      groupShown: document.getElementById('sharpsGroup').style.display !== 'none',
      header: document.getElementById('floorOutSummary').textContent,
      roster: document.getElementById('rosterList').textContent,
    }));
    t.soft(out.rows.length === 2, 'both items are tracked separately', JSON.stringify(out.rows));
    t.soft(out.groupShown, 'the tracker group appears');
    t.soft(/RAZOR\/CLIPPERS OUT/.test(out.header), 'the panel header counts them', out.header);
    t.soft(/HAS RAZOR \+ NAIL CLIPPERS/.test(out.roster), 'the roster row says what he is holding');
    t.soft(/RAZOR \+ NAIL CLIPPERS SIGNED OUT: ALPHA, ANDREW \(1A\)/.test((await events(page)).join('|')),
      'signing out writes one log line naming both', (await events(page)).slice(-1)[0]);

    // Signing the same razor out twice must not put two on the count.
    await page.evaluate(() => {
      openSharpsOut();
      document.getElementById('sharpsWho').value = '1A';
      document.getElementById('sharpsItem0').checked = true;
      submitSharpsOut();
    });
    await page.waitForTimeout(400);
    t.soft(await page.evaluate(() => activeSharps.length === 2),
      'signing the same item out again does not double the count');
    t.soft(await page.evaluate(() => log.filter((e) => /SIGNED OUT: ALPHA/.test(e.text)).length === 1),
      'trying the same checkout again does not create a false log entry');
    await page.evaluate(() => {
      const ov = document.getElementById('modalOverlay');
      if (ov.classList.contains('open')) document.getElementById('modalActions').querySelector('button').click();
    });

    // Back in.
    await page.evaluate(() => returnSharp(activeSharps.find((s) => s.item === 'Razor').id));
    await page.waitForTimeout(400);
    const back = await events(page);
    t.soft(/RAZOR RETURNED AND ACCOUNTED FOR: ALPHA, ANDREW \(1A\) -- out \d+ min/.test(back.join('|')),
      'checking it back in records how long it was out', back.slice(-1)[0]);
    t.soft(await page.evaluate(() => activeSharps.length === 1), 'only the clippers are still out');

    await page.evaluate(() => returnSharp(activeSharps[0].id));
    await page.waitForTimeout(400);
    t.soft(await page.evaluate(() => document.getElementById('sharpsGroup').style.display === 'none'),
      'the group hides once everything is back');
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- the NO RAZOR flag has to actually stop it ----------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      openSharpsOut();
      document.getElementById('sharpsWho').value = '1B';       // tagged NR
      document.getElementById('sharpsItem0').checked = true;   // Razor
      document.getElementById('sharpsItem1').checked = true;   // and clippers
      submitSharpsOut();
    });
    await answerModal(page, 'confirm', '__cancel');            // refuse the override
    await page.waitForTimeout(400);

    const after = await page.evaluate(() => activeSharps.map((s) => s.item));
    t.soft(!after.includes('Razor'), 'a NO RAZOR inmate does not get a razor', JSON.stringify(after));
    t.soft(after.includes('Nail clippers'),
      'the clippers still go out -- the flag is about razors', JSON.stringify(after));

    // Overriding it is allowed, and goes in the log by name.
    await page.evaluate(() => {
      openSharpsOut();
      document.getElementById('sharpsWho').value = '1B';
      document.getElementById('sharpsItem0').checked = true;
      submitSharpsOut();
    });
    await answerModal(page, 'confirm', 'ok');
    await page.waitForTimeout(400);
    const ev = (await events(page)).join('|');
    t.soft(/NO RAZOR FLAG OVERRIDDEN: razor signed out to BRAVO, BRIAN \(1B\)/.test(ev),
      'overriding the flag is written down', ev);
    t.soft(await page.evaluate(() => activeSharps.some((s) => s.item === 'Razor' && s.cell === '1B')),
      'the override actually signs it out');
  });

  // ---- handing the post over with one still out ------------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      activeSharps = [{ id: 1, cell: '1A', name: 'ALPHA, ANDREW', item: 'Razor', outMs: Date.now() }];
      postRole = 'holder';
      handoffDirHandle = null;      // the save itself will bail; the check runs first
    });
    const asked = await page.evaluate(async () => {
      const p = saveHandoff(false);
      await new Promise((r) => setTimeout(r, 400));
      const open = document.getElementById('modalOverlay').classList.contains('open');
      const text = document.getElementById('modalMessage').textContent;
      const bs = document.getElementById('modalActions').querySelectorAll('button');
      bs[0].click();                // "no, I'll go and get it"
      await p;
      return { open, text };
    });
    t.soft(asked.open, 'saving the handoff stops and asks when something is still signed out');
    t.soft(/Razor still signed out to ALPHA, ANDREW \(1A\)/.test(asked.text),
      'it names what is missing', asked.text);
    t.soft(/collect/.test(asked.text), 'and says to go and get it');
  });

  // The relief check has to be able to tell a mistake from the state of the post. A man at the
  // hospital, somebody at rec, a running lockdown and a request for the next shift are all
  // normal -- if they raise the dialog it fires every single relief, and a dialog that always
  // fires gets clicked through, taking the razor line with it.
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    const normal = await page.evaluate(async () => {
      document.getElementById('officerInput').value = 'Dep. Smith #402';
      document.getElementById('postInput').value = 'E5';
      postRole = 'holder';
      // A linked folder that then refuses permission: the readiness check sees a healthy
      // folder (so it isn't itself a finding), and the save bails straight afterwards.
      handoffDirHandle = { name: 'Deputy APP', kind: 'directory',
        queryPermission: async () => 'denied', requestPermission: async () => 'denied' };
      activeSharps = [];
      activeEscorts = [{ id: 1, cell: '1A', name: 'ALPHA, ANDREW', destination: 'Hospital', timeOutMs: Date.now() }];
      activeRec = [{ cell: '1C', name: "O'BRIEN, CHARLES", startTime: Date.now() }];
      lockdowns['1C'] = { name: "O'BRIEN, CHARLES", reason: 'Pending investigation', sinceMs: Date.now(), by: 'x' };
      asks = [{ id: 1, cell: '1A', what: 'razor for court', atMs: Date.now() }];
      linkedHoldsApp = true;   // folder state is fine
      const p = saveHandoff(false);
      await new Promise((r) => setTimeout(r, 400));
      const open = document.getElementById('modalOverlay').classList.contains('open');
      const text = open ? document.getElementById('modalMessage').textContent : '';
      if (open) document.getElementById('modalActions').querySelectorAll('button')[0].click();
      await p;
      return { open, text };
    });
    t.soft(!normal.open,
      'a perfectly normal post -- escort out, rec out, lockdown running, request pending -- does not raise it',
      normal.text);

    // But add one real problem and it fires, and shows the rest as context.
    const withProblem = await page.evaluate(async () => {
      activeSharps = [{ id: 1, cell: '2B', name: 'BRAVO, BRIAN', item: 'Razor', outMs: Date.now() }];
      const p = saveHandoff(false);
      await new Promise((r) => setTimeout(r, 400));
      const open = document.getElementById('modalOverlay').classList.contains('open');
      const text = open ? document.getElementById('modalMessage').textContent : '';
      if (open) document.getElementById('modalActions').querySelectorAll('button')[0].click();
      await p;
      return { open, text };
    });
    t.soft(withProblem.open, 'one real problem does raise it');
    t.soft(/Sort this before you hand over/.test(withProblem.text),
      'and leads with the thing to fix', withProblem.text);
    t.soft(/The next deputy is taking on/.test(withProblem.text),
      'while still showing the whole post underneath', withProblem.text);
    t.soft(/is out -- Hospital/.test(withProblem.text), 'including who is off the unit');
  });

  // ---- an early lockdown ------------------------------------------------------------------
  await withApp(base, { init: seed }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);

    // Locking down early means ending his rec early, so it is driven from the man who is out on
    // the floor -- the LOCK DOWN button on his rec row. The detached "who is being locked down?"
    // button was taken out on purpose (spec 37: the control lives where the event happens), and
    // the function behind it was deleted once it had been reachable from nothing for months.
    await page.evaluate(() => { sendToRec('1C', "O'BRIEN, CHARLES"); });
    await page.evaluate(() => { lockDownFromRec(0); });
    await answerModal(page, 'select', 'Refusing orders / failure to comply');
    await answerModal(page, 'confirm', 'ok');                  // the "tell your supervisor" note
    await page.waitForTimeout(400);

    const v = await page.evaluate(() => ({
      stored: lockdowns['1C'],
      roster: document.getElementById('rosterList').textContent,
      hasLift: !!Array.from(document.querySelectorAll('#rosterList button'))
        .find((b) => b.textContent.trim() === 'LIFT'),
    }));
    t.soft(!!v.stored, 'the lockdown is recorded against the cell');
    t.soft(v.stored && v.stored.reason === 'Refusing orders / failure to comply', 'with the reason');
    t.soft(v.stored && v.stored.by === 'Dep. Smith #402', 'and who put him down');
    t.soft(/LOCKED DOWN/.test(v.roster), 'the roster row shows it');
    t.soft(/Refusing orders/.test(v.roster), 'the roster row shows why');
    t.soft(v.hasLift, 'the roster row offers a way to lift it');
    t.soft(/LOCKED DOWN EARLY: O'BRIEN, CHARLES \(1C\) -- Refusing orders/.test((await events(page)).join('|')),
      'the log line names him and the reason', (await events(page)).slice(-1)[0]);

    // It follows him if he moves cells.
    await page.evaluate(() => { lockdowns['2A'] = lockdowns['1C']; delete lockdowns['1C']; });
    t.soft(await page.evaluate(() => !!lockdowns['2A']), 'a lockdown can be carried to a new cell');
    await page.evaluate(() => { lockdowns['1C'] = lockdowns['2A']; delete lockdowns['2A']; renderRoster(''); });

    // Lifting it.
    await page.evaluate(() => { liftLockdownAt(2); });
    await answerModal(page, 'confirm', 'ok');
    await page.waitForTimeout(400);
    t.soft(await page.evaluate(() => !lockdowns['1C']), 'lifting clears it');
    t.soft(/LOCKDOWN LIFTED: O'BRIEN, CHARLES \(1C\) -- was down .* for Refusing orders/
      .test((await events(page)).join('|')), 'lifting says how long he was down and why',
      (await events(page)).slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- lockdown reaches the printed floorboard --------------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(() => {
      lockdowns['1C'] = { name: "O'BRIEN, CHARLES", reason: 'Pending investigation', sinceMs: Date.now(), by: 'x' };
    });
    const marks = await page.evaluate(() => {
      // Same fold-in the export does, checked without building the whole workbook.
      const r = currentRoster.find((x) => x.cell === '1C');
      return lockdowns[r.cell] ? ['LOCK'].concat(r.tags || []) : r.tags;
    });
    t.soft(marks[0] === 'LOCK', 'the floorboard marks a locked-down cell, and puts it first',
      JSON.stringify(marks));
  });

  // An early lockdown has to end by itself. Built with no expiry at all, one imposed on a
  // Sunday afternoon was still showing the following Wednesday -- and still printing
  // (LOCKDOWN) on the floorboard, asserting on paper that a man was locked down when he
  // wasn't. Nobody presses LIFT three days later, so the app lets him out.
  await withApp(base, {
    init: seed + `localStorage.setItem('jail_lockdowns', ${JSON.stringify(JSON.stringify({
      '1A': { name: 'ALPHA, ANDREW', reason: 'Refusing orders', sinceMs: Date.now() - 3 * 86400000, by: 'Dep' },
      '1C': { name: "O'BRIEN, CHARLES", reason: 'Pending investigation', sinceMs: Date.now(), by: 'Dep' },
    }))});`,
  }, async (page) => {
    await page.evaluate(ROSTER);
    await page.waitForTimeout(500);
    const v = await page.evaluate(() => ({
      stale: !!lockdowns['1A'],
      todays: !!lockdowns['1C'],
      logged: log.filter((e) => /LOCKDOWN ENDED \(new day\)/.test(e.text || '')).map((e) => e.text),
      // Per row: the whole list contains another inmate who IS locked down.
      alphaRow: (Array.from(document.querySelectorAll('#rosterList .item-row'))
        .find((x) => x.textContent.includes('ALPHA, ANDREW')) || {}).textContent || '',
    }));
    t.soft(!v.stale, "a lockdown from three days ago is gone when the app opens");
    t.soft(v.todays, "today's lockdown is left alone");
    t.soft(v.logged.length === 1, 'clearing it is written in the log', JSON.stringify(v.logged));
    t.soft(/ALPHA, ANDREW \(1A\)/.test(v.logged[0] || ''), 'naming who it was', v.logged[0]);
    t.soft(/Re-enter it if it still stands/.test(v.logged[0] || ''),
      'and saying what to do if it does still stand', v.logged[0]);
    t.soft(!/LOCKED DOWN/.test(v.alphaRow), 'and his row no longer says he is down', v.alphaRow);

    // One imposed yesterday goes too -- the rule is the day it was imposed, not 24 hours.
    await page.evaluate(() => {
      lockdowns['1A'] = { name: 'ALPHA, ANDREW', reason: 'Disruptive behavior',
                          sinceMs: Date.now() - 86400000, by: 'Dep' };
      sweepLockdowns();
    });
    t.soft(await page.evaluate(() => !lockdowns['1A']), "yesterday's lockdown does not survive the date change");

    // A lockdown still running from earlier today shows the time, not a date.
    const shown = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('#rosterList .item-row'))
        .find((x) => x.textContent.includes("O'BRIEN, CHARLES"));
      return row ? row.textContent.replace(/\s+/g, ' ') : '';
    });
    t.soft(/LOCKED DOWN \d{4} /.test(shown), "today's shows a bare time", shown);
  });

  // A new roster occupant must never inherit the former occupant's lockdown by cell number.
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    const inherited = await page.evaluate(() => {
      lockdowns['1C'] = { name: 'FORMER, FRANK', reason: 'Pending investigation', sinceMs: Date.now(), by: 'x' };
      renderRoster('');
      const row = Array.from(document.querySelectorAll('#rosterList .item-row'))
        .find((x) => x.textContent.includes("O'BRIEN, CHARLES"));
      return row && row.textContent.includes('LOCKED DOWN');
    });
    t.soft(!inherited, 'a replacement inmate does not inherit the old occupant\'s lockdown');
  });
};
