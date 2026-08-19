'use strict';
// "If a keep separate is made for an inmate we're supposed to send one in for each inmate.
//  Is the app able to do that? If it's several keep separates can it create one for all of
//  them so they all get k/s from each other, or decide who gets a k/s from who?"
//
// It could do neither. A keep separate was one pair at a time, and it offered exactly one
// Miscellaneous Update -- for the inmate whose tag was clicked. The other man got the tag in
// the app and no form at all, so the paperwork went in half done every time.
//
// Three men is not three separate problems. It is one order that reaches Slating as three
// forms, each naming the other two. And there are two real shapes: everyone separate from
// everyone (co-defendants, a three-way fight), or everyone separate from one man only -- he
// is the problem and the others are fine together. The app asks rather than guessing, and
// only when it matters: with two men the question has no meaning.

const { withApp } = require('../lib');

const ROSTER = () => {
  currentRoster = [
    { id: '0000001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '0000002', cell: '1B', name: 'BRAVO, BRENDAN', tags: [] },
    { id: '0000003', cell: '1C', name: 'CHARLIE, MARCUS', tags: [] },
    { id: '0000004', cell: '1D', name: 'DELTA, DAVID', tags: [] },
  ];
  saveRosterData(); filterRoster();
};

// Drives the picker: a list of names to choose, then "That's everyone".
const runKs = (page, from, choose, opts) => page.evaluate(async ({ from, choose, opts }) => {
  const queue = choose.slice();
  window.__forms = [];
  window.__asked = [];
  appAlert = async () => {};
  pickKeepSeparateRoster = async () => choose.map(want =>
    currentRoster.find(r => r.name.indexOf(want) !== -1)).filter(Boolean);
  appSelect = async (msg, options) => {
    window.__asked.push(msg);
    // The three-way question about the men among themselves.
    if (options.some((o) => o.value === 'all')) return opts.shape || 'all';
    const want = queue.shift();
    if (!want) return options.some((o) => o.value === '__done') ? '__done' : null;
    const hit = options.find((o) => o.label.indexOf(want) !== -1);
    return hit ? hit.value : null;
  };
  appConfirm = async (msg) => {
    window.__asked.push(msg);
    if (/Update Slating|Miscellaneous Update/.test(msg)) return !opts.noForms;
    // "Keep X and Y separate from each other as well?" -- answered from a list the test gives.
    const m = msg.match(/^Keep (.+?) and (.+?) separate from each other as well\?$/);
    if (m) return (opts.pairs || []).some((p) =>
      p.split('|').every((part) => m[1].indexOf(part) !== -1 || m[2].indexOf(part) !== -1));
    return true;
  };
  // Catch each form as it opens instead of filling it in. Unless the test wants the queue
  // left standing, each one is answered as though the deputy saved it, so the next opens --
  // which is the real path the forms come out on.
  openMiscUpdate = async (ctx) => {
    window.__forms.push({ name: ctx.inmate.name, info: ctx.info, remaining: ctx.ksRemaining });
    if (!opts.stall) await ksQueueAfterClose(true);
  };
  const inmate = currentRoster.find((r) => r.name.indexOf(from) !== -1);
  await promptKeepSeparate(inmate);
  return { forms: window.__forms, asked: window.__asked };
}, { from, choose, opts: opts || {} });

const ksOf = (page, who) => page.evaluate((w) => {
  const r = currentRoster.find((x) => x.name.indexOf(w) !== -1);
  return (r.ksWith || []).map((k) => k.name).sort();
}, who);
const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));

exports.name = 'keep separate: who from whom, and a form for each of them';

exports.run = async (base, t) => {
  // ---- The real deputy-facing picker: one scrollable roster, multiple checks ------------------
  await withApp(base, { init: "localStorage.setItem('jail_inventory_done','skip');" }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const missing = await page.evaluate(async () => {
      window.__ksAlert = '';
      appAlert = async (message) => { window.__ksAlert = message; };
      openMiscUpdate();
      await muPreset('keepsep');
      return window.__ksAlert;
    });
    t.soft(/Select the inmate from the roster first/.test(missing),
      'the Misc Update button cannot silently choose the first inmate when none was selected', missing);
    await page.evaluate(() => {
      appConfirm = async () => false; // link them, but do not open forms in this UI-only check
      appSelect = async () => 'all'; // all three are kept from one another
      window.__ksDone = false;
      openMiscUpdate();
    });
    await page.selectOption('#muInmate', '0');
    await page.click('#muKeepSeparateBtn');
    await page.evaluate(() => {
      // The button awaits the picker. Observe completion without blocking Playwright here.
      const timer = setInterval(() => {
        if (!document.getElementById('ksPickerOverlay').classList.contains('open')) {
          clearInterval(timer); window.__ksDone = true;
        }
      }, 10);
    });
    await page.waitForTimeout(100);

    const picker = await page.evaluate(() => ({
      open: document.getElementById('ksPickerOverlay').classList.contains('open'),
      names: document.getElementById('ksPickerList').textContent,
      rows: document.querySelectorAll('#ksPickerList input[type=checkbox]').length,
      disabled: document.getElementById('ksPickerContinue').disabled,
      scroll: getComputedStyle(document.getElementById('ksPickerList')).overflowY,
    }));
    t.soft(picker.open && picker.rows === 3, 'Misc Update → Keep Separate opens one roster picker with every eligible inmate');
    t.soft(/BRAVO, BRENDAN/.test(picker.names) && /CHARLIE, MARCUS/.test(picker.names),
      'the picker is readable by inmate name', picker.names);
    t.soft(picker.disabled && picker.scroll === 'auto',
      'Continue waits for a selection and the roster can scroll', JSON.stringify(picker));

    await page.check('#ksPickerList input[value="1"]');
    await page.check('#ksPickerList input[value="2"]');
    const selected = await page.evaluate(() => ({
      text: document.getElementById('ksPickerCount').textContent,
      button: document.getElementById('ksPickerContinue').textContent,
      disabled: document.getElementById('ksPickerContinue').disabled,
    }));
    t.soft(/2 inmates selected/.test(selected.text) && /2 Selected/.test(selected.button) && !selected.disabled,
      'the picker confirms how many people will receive updates', JSON.stringify(selected));

    await page.click('#ksPickerContinue');
    await page.waitForFunction(() => window.__ksDone === true);
    t.eq((await ksOf(page, 'ALPHA')).join(' | '), 'BRAVO, BRENDAN | CHARLIE, MARCUS',
      'one Continue applies every checked inmate');
    t.soft(pageErrors.length === 0, 'the roster picker raises no page errors', pageErrors[0]);
  });
  // ---- Two men: unchanged, and no question that has no meaning --------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO']);

    t.soft(!out.asked.some((m) => /Who From Whom|all of them/.test(m)),
      'two men are not asked who is separate from whom', JSON.stringify(out.asked));
    t.eq((await ksOf(page, 'ALPHA')).join(','), 'BRAVO, BRENDAN', 'the pair is linked');
    t.eq((await ksOf(page, 'BRAVO')).join(','), 'ALPHA, ANDREW', 'both ways, as it always was');

    // The gap that started this: the other man never got a form.
    t.eq(out.forms.length, 2, 'a form for each of them, not one');
    t.soft(out.forms[0].name === 'ALPHA, ANDREW' && /BRAVO, BRENDAN \(Slate #0000002\)/.test(out.forms[0].info),
      "the first names the other man and his slate number", JSON.stringify(out.forms[0]));
    t.soft(out.forms[1].name === 'BRAVO, BRENDAN' && /ALPHA, ANDREW \(Slate #0000001\)/.test(out.forms[1].info),
      'and the second is the other way round', JSON.stringify(out.forms[1]));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Three men, all from each other ----------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE']);

    t.soft(out.asked.some((m) => /What about those 2 among themselves/.test(m)),
      'three men are asked about the other two among themselves, by name',
      JSON.stringify(out.asked.filter((m) => /among themselves/.test(m))));
    t.soft(out.asked.some((m) => /is now kept separate from BRAVO, BRENDAN, CHARLIE, MARCUS/.test(m)),
      'and the question names who he has just been kept from', JSON.stringify(out.asked.slice(-2)));
    t.eq((await ksOf(page, 'ALPHA')).join(' | '), 'BRAVO, BRENDAN | CHARLIE, MARCUS', 'A is kept from both');
    t.eq((await ksOf(page, 'BRAVO')).join(' | '), 'ALPHA, ANDREW | CHARLIE, MARCUS',
      'and B is kept from C as well, which is the point of the group');
    t.eq((await ksOf(page, 'CHARLIE')).join(' | '), 'ALPHA, ANDREW | BRAVO, BRENDAN', 'and C from both');

    t.eq(out.forms.length, 3, 'three forms, one per man');
    t.soft(/BRAVO, BRENDAN[^.]*CHARLIE, MARCUS/.test(out.forms[0].info),
      "each form names that man's own two", out.forms[0].info);
    t.soft(/ALPHA, ANDREW[^.]*CHARLIE, MARCUS/.test(out.forms[1].info),
      'including the pairing he was not clicked on', out.forms[1].info);
    t.eq(out.forms[0].remaining, 2, 'and the dialog says how many are still to come');

    t.soft(/KEEP SEPARATE SET: ALPHA, ANDREW from BRAVO, BRENDAN, CHARLIE, MARCUS \(and all of them from each other\)/
      .test((await events(page)).join('|')), 'the log names all three and the shape',
      (await events(page)).slice(-1)[0]);
  });

  // ---- Three men, all from one --------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { shape: 'first' });

    t.eq((await ksOf(page, 'ALPHA')).join(' | '), 'BRAVO, BRENDAN | CHARLIE, MARCUS', 'A is kept from both');
    t.eq((await ksOf(page, 'BRAVO')).join(' | '), 'ALPHA, ANDREW', 'but B is only kept from A');
    t.eq((await ksOf(page, 'CHARLIE')).join(' | '), 'ALPHA, ANDREW',
      'and C from A -- B and C are fine together, which is what was said');

    t.eq(out.forms.length, 3, 'still a form for each man named');
    t.soft(/BRAVO, BRENDAN[^.]*CHARLIE, MARCUS/.test(out.forms[0].info), "A's names both", out.forms[0].info);
    t.soft(out.forms[1].info === 'Inmate is to be kept separate from ALPHA, ANDREW (Slate #0000001).',
      "and B's names only A", out.forms[1].info);
    t.soft(/are fine together\)/.test((await events(page)).join('|')),
      'the log says the others were left able to share a cell', (await events(page)).slice(-1)[0]);
  });

  // ---- Picking the pairs one at a time --------------------------------------------------------
  // The middle answer, and the reason there are three of them. One man fought two others on
  // separate days: he is kept from both, and those two are still fine with each other -- but
  // add a fourth who did fall out with one of them and the shape is neither end.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE', 'DELTA'],
      { shape: 'pick', pairs: ['BRAVO|DELTA'] });

    const pairQuestions = out.asked.filter((m) => /separate from each other as well/.test(m));
    t.eq(pairQuestions.length, 3, 'every pair among the other three is asked about, by name');
    t.soft(pairQuestions.every((m) => /^Keep [A-Z]+, [A-Z]+ and [A-Z]+, [A-Z]+ separate/.test(m)),
      'each question names both men', JSON.stringify(pairQuestions));

    t.eq((await ksOf(page, 'ALPHA')).join(' | '), 'BRAVO, BRENDAN | CHARLIE, MARCUS | DELTA, DAVID',
      'he is kept from all three, which is not in question');
    t.eq((await ksOf(page, 'BRAVO')).join(' | '), 'ALPHA, ANDREW | DELTA, DAVID',
      'the one pair that was picked is linked');
    t.eq((await ksOf(page, 'CHARLIE')).join(' | '), 'ALPHA, ANDREW',
      'and the two that were not are still able to share a cell');
    t.eq((await ksOf(page, 'DELTA')).join(' | '), 'ALPHA, ANDREW | BRAVO, BRENDAN', 'both ways');

    t.eq(out.forms.length, 4, 'four men named, four forms');
    const bravo = out.forms.find((f) => f.name === 'BRAVO, BRENDAN');
    t.soft(/ALPHA, ANDREW[^.]*DELTA, DAVID/.test(bravo.info),
      "and each form says exactly what was linked, not what the shape implies", bravo.info);
    const charlie = out.forms.find((f) => f.name === 'CHARLIE, MARCUS');
    t.soft(!/DELTA/.test(charlie.info), 'nobody gets a pairing on their form that was not set',
      charlie.info);

    t.soft(/and BRAVO, BRENDAN \/ DELTA, DAVID\)/.test((await events(page)).join('|')),
      'the log names the extra pair rather than calling it a group', (await events(page)).slice(-1)[0]);
  });

  // ---- The forms are not quietly dropped ------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { stall: true });
    const left = await page.evaluate(async () => {
      // Two still queued behind the one that just opened. Close without saving and say no.
      appConfirm = async (m) => { window.__said = m; return false; };
      appAlert = async () => {};
      closeMiscUpdate();
      await new Promise((r) => setTimeout(r, 50));
      return { said: window.__said, queue: ksFormQueue.length };
    });
    t.soft(/more keep separate/.test(left.said || ''),
      'closing one unsaved asks about the rest rather than dropping them', left.said);
    t.eq(left.queue, 0, 'saying stop clears the queue');
    t.soft(/KEEP SEPARATE FORMS NOT COMPLETED: 2 still owed to Slating/.test((await events(page)).join('|')),
      'and the log records what is still owed, so it is not just forgotten',
      (await events(page)).slice(-1)[0]);
  });

  // Saying no to the forms altogether still links the men -- the order stands either way.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO'], { noForms: true });
    t.eq(out.forms.length, 0, 'no forms opened when the deputy says no');
    t.eq((await ksOf(page, 'BRAVO')).join(','), 'ALPHA, ANDREW', 'but the keep separate is still set');
  });
};
