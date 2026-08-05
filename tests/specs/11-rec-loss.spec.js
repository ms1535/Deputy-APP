'use strict';
// Loss of rec, in days.
//
// A sanction runs across days and three shifts of different people. Until this, the only thing
// keeping a man who lost his rec off the rec sheet was whoever was on the post remembering, and
// the reason had to be picked by hand every single day. Both directions of getting it wrong end
// in a grievance: held past his time, or given rec he isn't entitled to. So the app counts the
// days, writes his sheet line itself, refuses to send him out without being told twice, and
// lets him go the moment it's served.

const { withApp } = require('../lib');

const ROSTER = `
  currentRoster = [
    { id: '2604517', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '2604519', cell: '1C', name: "O'BRIEN, CHARLES", tags: [] }
  ];
  document.getElementById('officerInput').value = 'Deputy Simms #1535';
  renderRoster('');
`;
const seed = `localStorage.setItem('jail_inventory_done','skip');`;

const answerModal = async (page, value) => {
  await page.waitForFunction(() => document.getElementById('modalOverlay').classList.contains('open'),
    null, { timeout: 5000 });
  await page.evaluate((v) => {
    if (v !== '__ok' && v !== '__cancel') document.getElementById('modalInput').value = v;
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    (v === '__cancel' ? bs[0] : bs[bs.length - 1]).click();
  }, value);
  await page.waitForTimeout(220);
};

const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));

// Imposes a restriction directly, dated N days into the past, so a multi-day sanction can be
// checked without waiting days for it.
const impose = (cell, name, days, startedDaysAgo, charge) => `
  recLoss[${JSON.stringify(cell)}] = { name: ${JSON.stringify(name)}, days: ${days},
    startMs: Date.now() - ${startedDaysAgo} * 86400000, charge: ${JSON.stringify(charge || '')}, by: 'Dep' };
  saveRecLoss(); saveRecLossToSheet(); renderRoster('');
`;

exports.name = 'loss of rec, counted in days';

exports.run = async (base, t) => {
  // ---- imposing it ----------------------------------------------------------------------
  await withApp(base, { init: seed }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);

    await page.evaluate(() => { handleRecLossClick(); });
    await answerModal(page, '1C');
    await answerModal(page, '5');
    await answerModal(page, 'Refusing orders');
    await answerModal(page, '__ok');           // the confirmation note
    await page.waitForTimeout(300);

    const v = await page.evaluate(() => ({
      stored: recLoss['1C'],
      roster: document.getElementById('rosterList').textContent.replace(/\s+/g, ' '),
      sheet: recRoundLog['1C'],
    }));
    t.soft(!!v.stored, 'the restriction is recorded');
    t.soft(v.stored && v.stored.days === 5, 'with the number of days', JSON.stringify(v.stored));
    t.soft(v.stored && v.stored.charge === 'Refusing orders', 'and what it was for');
    t.soft(/NO REC -- day 1 of 5, 5 left/.test(v.roster), 'the roster row counts the days', v.roster);
    t.soft(v.sheet && v.sheet.reason === 'Inmate in Disciplinary Segregation',
      'and his rec sheet line is filled in for him without anyone touching it', JSON.stringify(v.sheet));
    t.soft(/LOSS OF REC: O'BRIEN, CHARLES \(1C\) -- 5 days, through /.test((await events(page)).join('|')),
      'the log says how long and until when', (await events(page)).slice(-1)[0]);

    // Rubbish in the days box is refused rather than stored.
    for (const bad of ['0', '-3', 'five', '999']) {
      await page.evaluate(() => { handleRecLossClick(); });
      await answerModal(page, '1A');
      await answerModal(page, bad);
      await answerModal(page, '__ok');         // the "1 to 60" alert
      await page.waitForTimeout(200);
      t.soft(await page.evaluate(() => !recLoss['1A']), `"${bad}" days is refused`);
    }
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- it counts the days, and lets him go when they're served ---------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);

    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 5, 2));   // day 3 of 5
    let v = await page.evaluate(() => document.getElementById('rosterList').textContent.replace(/\s+/g, ' '));
    t.soft(/day 3 of 5, 3 left/.test(v), 'a restriction imposed two days ago reads day 3 of 5', v);

    // Last day: still serving.
    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 5, 4));
    await page.evaluate(() => sweepRecLoss());
    t.soft(await page.evaluate(() => !!recLoss['1C']), 'on the final day he is still serving');
    v = await page.evaluate(() => document.getElementById('rosterList').textContent.replace(/\s+/g, ' '));
    t.soft(/day 5 of 5, 1 left/.test(v), 'and the row says it is his last day', v);

    // A day past: served.
    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 5, 5));
    await page.evaluate(() => sweepRecLoss());
    await page.waitForTimeout(200);
    t.soft(await page.evaluate(() => !recLoss['1C']), 'the day after the last one, it clears itself');
    t.soft(/REC RESTRICTION SERVED AND ENDED: O'BRIEN, CHARLES \(1C\) -- 5 days/.test((await events(page)).join('|')),
      'and says so in the log without anybody pressing anything', (await events(page)).slice(-1)[0]);
  });

  // ---- it stops him being sent out --------------------------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 10, 1, 'Fighting'));

    const idx = await page.evaluate(() => currentRoster.findIndex((r) => r.cell === '1C'));
    await page.evaluate((i) => { sendToRecAt(i); }, idx);
    const asked = await page.evaluate(() => document.getElementById('modalMessage').textContent);
    t.soft(/serving a loss of rec/.test(asked), 'sending him out stops and says why', asked);
    t.soft(/Day 2 of 10/.test(asked), 'naming the day he is on', asked);
    t.soft(/Fighting/.test(asked), 'and what it was for', asked);

    await answerModal(page, '__cancel');
    t.soft(await page.evaluate(() => activeRec.length === 0), 'saying no leaves him where he is');

    // The deputy can still overrule it, and that goes on the record.
    await page.evaluate((i) => { sendToRecAt(i); }, idx);
    await answerModal(page, '__ok');
    await page.waitForTimeout(300);
    t.soft(await page.evaluate(() => activeRec.some((r) => r.cell === '1C')), 'overruling actually sends him');
    t.soft(/LOSS OF REC OVERRIDDEN: O'BRIEN, CHARLES \(1C\) sent out on day 2 of 10/
      .test((await events(page)).join('|')), 'and the override is logged by name and day',
      (await events(page)).slice(-1)[0]);

    // Somebody not serving goes out with no fuss.
    const other = await page.evaluate(() => currentRoster.findIndex((r) => r.cell === '1A'));
    await page.evaluate((i) => { sendToRecAt(i); }, other);
    await page.waitForTimeout(300);
    t.soft(await page.evaluate(() => document.getElementById('modalOverlay').classList.contains('open') === false),
      'a man who is not serving is not asked about');
    t.soft(await page.evaluate(() => activeRec.some((r) => r.cell === '1A')), 'and just goes');
  });

  // ---- ending it early, and the paperwork -------------------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 7, 2));

    const idx = await page.evaluate(() => currentRoster.findIndex((r) => r.cell === '1C'));
    await page.evaluate((i) => { endRecLossAt(i); }, idx);
    await answerModal(page, '__ok');
    await page.waitForTimeout(300);
    t.soft(await page.evaluate(() => !recLoss['1C']), 'END clears it');
    t.soft(/REC RESTRICTION ENDED EARLY: O'BRIEN, CHARLES \(1C\) -- served 3 of 7 days/
      .test((await events(page)).join('|')), 'recording how much was served',
      (await events(page)).slice(-1)[0]);

    // The mass "no rec" must not paper over a disciplinary line with "didn't request it".
    await page.evaluate(impose('1C', "O'BRIEN, CHARLES", 7, 0));
    await page.evaluate(() => { recRoundLog = {}; saveRecLossToSheet(); });
    const sheet = await page.evaluate(() => recRoundLog['1C'] && recRoundLog['1C'].reason);
    t.soft(sheet === 'Inmate in Disciplinary Segregation',
      'his sheet line stays the disciplinary reason', String(sheet));

    // And it reaches the printed floorboard.
    const marks = await page.evaluate(() => {
      const r = currentRoster.find((x) => x.cell === '1C');
      let m = r.tags || [];
      if (recLossFor(r.cell, r.name)) m = ['NOREC'].concat(m);
      return m;
    });
    t.soft(marks[0] === 'NOREC', 'the floorboard marks him', JSON.stringify(marks));
  });

  // ---- a new man in the same cell does not inherit it -------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(ROSTER);
    const inherited = await page.evaluate(() => {
      recLoss['1C'] = { name: 'FORMER, FRANK', days: 10, startMs: Date.now(), charge: '', by: 'x' };
      renderRoster('');
      const row = Array.from(document.querySelectorAll('#rosterList .item-row'))
        .find((x) => x.textContent.includes("O'BRIEN, CHARLES"));
      // Every row has a "NO REC" dropdown in its actions, so match the restriction text.
      return { shown: row && /NO REC -- day/.test(row.textContent),
               blocks: !!recLossFor('1C', "O'BRIEN, CHARLES") };
    });
    t.soft(!inherited.shown, "a replacement inmate does not show the old occupant's restriction");
    t.soft(!inherited.blocks, 'and is not blocked from rec by it');
  });

  // ---- it survives the shift changing -----------------------------------------------------
  await withApp(base, {
    init: seed + `localStorage.setItem('jail_rec_loss', ${JSON.stringify(JSON.stringify({
      '1C': { name: "O'BRIEN, CHARLES", days: 10, startMs: Date.now() - 3 * 86400000, charge: 'Fighting', by: 'Dep' },
    }))});`,
  }, async (page) => {
    await page.evaluate(ROSTER);
    await page.waitForTimeout(300);
    const v = await page.evaluate(() => ({
      still: !!recLoss['1C'],
      roster: document.getElementById('rosterList').textContent.replace(/\s+/g, ' '),
    }));
    t.soft(v.still, 'a restriction from an earlier shift is still there when the app opens');
    t.soft(/day 4 of 10, 7 left/.test(v.roster), 'with the days counted on', v.roster);
  });
};
