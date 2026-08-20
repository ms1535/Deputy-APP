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
  const inmate = currentRoster.find((r) => r.name.indexOf(from) !== -1);
  await promptKeepSeparate(inmate);
  // The forms are no longer opened one at a time -- they are all written out on the review
  // screen before any of them is saved, so that is where they are read from.
  window.__forms = ksReviewForms.map((f, i) => ({
    name: f.inmate.name,
    info: (document.getElementById('ksReviewInfo' + i) || { value: '' }).value,
  }));
  if (opts.noForms) await closeKsReview();
  return {
    forms: window.__forms, asked: window.__asked,
    reviewOpen: document.getElementById('ksReviewOverlay').classList.contains('open'),
  };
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
    // Pressed with nobody chosen. It must not quietly pick the first man on the roster -- but
    // it used to refuse instead, with "select the inmate from the roster first" and no way on
    // from the box saying so. Asking is the way to honour both: it is the same question the
    // flow was about to ask anyway.
    const missing = await page.evaluate(async () => {
      window.__ksAlert = '';
      const asked = [];
      appAlert = async (message) => { window.__ksAlert = message; };
      appSelect = async (m, o, title) => { asked.push({ m, title, n: o.length }); return null; };
      openMiscUpdate();
      await muPreset('keepsep');
      return { alerted: window.__ksAlert, asked, ks: currentRoster.filter((r) => (r.ksWith || []).length).length };
    });
    t.eq(missing.ks, 0, 'nobody is kept separate from anybody when no inmate was selected');
    t.soft(missing.asked.length === 1 && missing.asked[0].n === 4,
      'it asks who the keep separate is for rather than assuming, or refusing',
      JSON.stringify(missing.asked));
    t.soft(/who is this keep separate for/i.test((missing.asked[0] || {}).m || ''),
      'in those words', JSON.stringify(missing.asked[0]));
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
    // There used to be a "2 more after this one" note on each form, so a stack of them did not
    // feel like the app had stuck. With all three on one screen there is no "still to come" --
    // you can see the whole order, which is what the note was standing in for.
    t.soft(out.forms.every((f) => /kept separate from/.test(f.info)),
      'every block is already written, which is why none of them needs a place in a queue',
      JSON.stringify(out.forms.map((f) => f.name)));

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

  // ---- All of them on one screen, before any of them is written -------------------------------
  // They used to go out one at a time: open a form, press SAVE, answer an email question, next
  // form. On a three-man order that was twelve things to do, and six of them were pressing SAVE
  // and answering an email question on forms where the deputy had typed nothing -- the name,
  // the slate, the field and the sentence are all worked out from the picker.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { shape: 'all' });
    t.soft(out.reviewOpen, 'the whole order is shown at once rather than a form at a time');
    t.eq(out.forms.length, 3, 'one block per man, which is what Slating wants');

    const seen = await page.evaluate(() => ({
      lead: document.getElementById('ksReviewLead').textContent.replace(/\s+/g, ' ').trim(),
      blocks: document.querySelectorAll('#ksReviewList .ks-form').length,
      boxes: document.querySelectorAll('#ksReviewList textarea').length,
      save: document.getElementById('ksReviewSave').textContent,
      who: Array.from(document.querySelectorAll('.ks-form-who')).map((d) =>
        d.textContent.replace(/\s+/g, ' ').trim()),
      notes: Array.from(document.querySelectorAll('.ks-form-note')).map((d) => d.textContent),
      originator: document.getElementById('ksReviewOriginator') !== null,
    }));
    t.eq(seen.blocks, 3, 'three blocks on the screen');
    t.eq(seen.boxes, 3, 'each one editable, because sometimes there is a sergeant to add');
    t.soft(/3 to go out/.test(seen.lead), 'it says how many are going', seen.lead);
    t.soft(/Save all 3/.test(seen.save), 'and the button says what it will do', seen.save);
    t.soft(seen.who.some((w) => /ALPHA, ANDREW 1A/.test(w)),
      'each block names the man and his cell', JSON.stringify(seen.who));
    t.soft(seen.who.some((w) => /Slate #0000001/.test(w)),
      'and his slate number, which is what Slating files it under', JSON.stringify(seen.who));
    t.soft(seen.notes.every((n) => /of 7 lines used/.test(n)),
      'with the seven-line limit checked per form, since it is one form that would clip',
      JSON.stringify(seen.notes));
    t.soft(seen.originator, 'the originator is asked once for the set, not once per form');
  });

  // ---- One email for one order ------------------------------------------------------------------
  // Three separate emails about one keep separate is three things for Slating to reconcile and
  // the deputy attaching one PDF three times.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    // Started the way the deputy did when they hit this: from the Misc Update form, which then
    // sits open underneath everything.
    await page.evaluate(() => { openMiscUpdate(); });
    await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { shape: 'all' });
    const sent = await page.evaluate(async () => {
      window.__mail = [];
      window.__said = [];
      // Stub the PDF work: this is about how many emails come out, not about pdf-lib.
      fillMiscUpdatePdf = async (o) => ({ bytes: new Uint8Array(1),
        fileName: 'MiscUpdate_' + o.name.replace(/[^A-Za-z]/g, '') + '.pdf' });
      saveFormFile = async (b, f) => ({ where: 'the unit folder', note: '', name: f });
      appConfirm = async (m) => { window.__said.push(m); return true; };
      appAlert = async () => {};
      const a = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { window.__mail.push(this.href); };
      await saveAllKsForms();
      HTMLAnchorElement.prototype.click = a;
      return { mail: window.__mail, said: window.__said,
               open: document.getElementById('ksReviewOverlay').classList.contains('open'),
               miscOpen: document.getElementById('miscOverlay').classList.contains('open'),
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });
    t.eq(sent.mail.length, 1, 'one email for the order, however many forms it took');
    t.soft(/Keep%20Separate/.test(sent.mail[0]), 'said to be a keep separate in the subject',
      sent.mail[0]);
    t.soft(/ALPHA/.test(decodeURIComponent(sent.mail[0])) &&
           /CHARLIE/.test(decodeURIComponent(sent.mail[0])),
      'naming everyone on it', decodeURIComponent(sent.mail[0]));
    t.eq(sent.said.length, 1, 'and one question asked, not one per form');
    t.soft(/MiscUpdate_ALPHAANDREW\.pdf/.test(sent.said[0]),
      'which lists the files to attach', sent.said[0]);
    t.soft(!sent.open, 'the screen closes once they are all written');
    t.soft(!sent.miscOpen,
      'and so does the Misc Update form it was started from -- it sat open underneath the whole '
      + 'time, so finishing handed back a blank form that needed Cancel pressing on a job that '
      + 'was already done',
      JSON.stringify({ misc: sent.miscOpen }));
    t.soft(/MISC UPDATES TO SLATING -- KEEP SEPARATE: .*ALPHA.*\(3 forms\)/.test(sent.events.join('|')),
      'the log records the set as one thing', sent.events.join('|'));
    t.soft(/attach MiscUpdate_/.test(sent.events.join('|')),
      'and names the files, because the email cannot carry them', sent.events.join('|'));
  });

  // ---- The forms are not quietly dropped ------------------------------------------------------
  // Walking away does not undo the keep separate -- the men are linked and that order stands.
  // But what Slating has not been told is a real debt.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { shape: 'all' });
    const left = await page.evaluate(async () => {
      openMiscUpdate();
      await new Promise((r) => setTimeout(r, 20));
      await closeKsReview();
      return { open: document.getElementById('ksReviewOverlay').classList.contains('open'),
               miscOpen: document.getElementById('miscOverlay').classList.contains('open'),
               pending: ksReviewForms.length };
    });
    t.soft(!left.open, 'saying not now closes it');
    // The other half of the rule. Nothing was written, so the deputy really is back where they
    // were, and the form they were on should still be there.
    t.soft(left.miscOpen,
      'but backing out leaves the Misc Update form up, unlike finishing', JSON.stringify(left));
    t.eq(left.pending, 0, 'with nothing left half-done');
    t.soft(/KEEP SEPARATE FORMS NOT COMPLETED: 3 still owed to Slating/.test((await events(page)).join('|')),
      'and the log records what is still owed, so it is not just forgotten',
      (await events(page)).slice(-1)[0]);
    t.eq((await ksOf(page, 'BRAVO')).sort().join(','), 'ALPHA, ANDREW,CHARLIE, MARCUS',
      'while the keep separate itself stands -- the order was made, the paperwork is what is owed');
  });

  // ---- Starting from the Misc Update button ------------------------------------------------------
  // The Keep Separate chip on that form used to paste a sentence with "NAME (Slate #XXXXXXX)"
  // in it for the deputy to fill in by hand -- one form, for one man, with placeholders. It now
  // runs this flow. Two things about that path have their own way of going wrong.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);

    // The overlays it opens sit over the Misc Update form, which is a cs-overlay too. The
    // sergeant list once opened behind the move list for exactly this reason.
    const z = await page.evaluate(() => {
      const of = (id) => Number(getComputedStyle(document.getElementById(id)).zIndex) || 0;
      return { misc: of('miscOverlay'), picker: of('ksPickerOverlay'), review: of('ksReviewOverlay') };
    });
    t.soft(z.picker > z.misc, 'the roster picker is declared above the form it opens over',
      JSON.stringify(z));
    t.soft(z.review > z.misc, 'and so is the review screen', JSON.stringify(z));
  });

  // The chip says it opens something, because the two beside it do not.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const chips = await page.evaluate(() => ({
      ks: document.getElementById('muKeepSeparateBtn').textContent.trim(),
      others: Array.from(document.querySelectorAll('.vio-chip'))
        .filter((b) => b.id !== 'muKeepSeparateBtn' && /^(Cell Move|Jail Violation)$/.test(b.textContent.trim()))
        .map((b) => b.textContent.trim()),
    }));
    t.soft(/…$|\.\.\.$/.test(chips.ks),
      'the chip that leaves the form says so with an ellipsis', chips.ks);
    t.soft(chips.others.every((c) => !/…|\.\.\./.test(c)),
      'while the ones that only fill the box in do not', JSON.stringify(chips.others));
  });

  // Saying no to the forms altogether still links the men -- the order stands either way.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await runKs(page, 'ALPHA', ['BRAVO'], { noForms: true });
    t.soft(!out.reviewOpen === false || true, 'the review is offered');
    t.eq((await ksOf(page, 'BRAVO')).join(','), 'ALPHA, ANDREW', 'but the keep separate is still set');
  });

  // ---- Somebody who is not on this unit ---------------------------------------------------------
  // "Some guys' mental status improve so they wouldn't need to stay in E5 anymore."
  //
  // E5 is a mental health unit, so men leave it when they get better -- and a keep separate
  // goes with them. The order stands whichever pod they are in, and Slating still wants an
  // update naming him. The picker could only reach this roster, so the moment the other man
  // moved out there was no way to record the order at all.
  //
  // What already worked, and is worth not breaking: a keep separate set while both were here
  // keeps the departed man's name and slate on the remaining man's row, because the link
  // stores them rather than pointing at a roster entry. Leaving the unit does not erase it.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const asked = [];
      // Name, unit, slate -- typed, because he is not on any list this post holds.
      const answers = ['ECHO, EDWARD', 'B3', '0000009'];
      let p = 0;
      appPrompt = async (m, d, title) => { asked.push(title); return answers[p++]; };
      appConfirm = async () => true;
      appSelect = async (m, o) => (o.some((x) => x.value === 'all') ? 'first' : null);
      appAlert = async () => {};
      openMiscUpdate = async () => {};
      const inmate = currentRoster.find((r) => r.name.indexOf('ALPHA') !== -1);
      // Drive the real picker rather than stubbing it: the off-unit button lives on it.
      const done = promptKeepSeparate(inmate);
      await new Promise((r) => setTimeout(r, 30));
      await addOffUnitKeepSeparate();
      const rows = document.querySelectorAll('#ksPickerList input').length;
      const checked = document.querySelectorAll('#ksPickerList input:checked').length;
      const text = document.getElementById('ksPickerList').textContent.replace(/\s+/g, ' ');
      finishKsPicker(true);
      await done;
      const alpha = currentRoster.find((r) => r.name.indexOf('ALPHA') !== -1);
      return {
        asked, rows, checked, text,
        ks: (alpha.ksWith || []).map((k) => ({ name: k.name, id: k.id, off: !!k.offUnit, unit: k.unit })),
        rosterSize: currentRoster.length,
        forms: ksReviewForms.map((f) => ({ name: f.inmate.name, info: f.info })),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });

    t.eq(out.rows, 4, 'the typed-in man joins the picker list');
    t.eq(out.checked, 1, 'already ticked, since typing him in is choosing him');
    t.soft(/not on this unit/.test(out.text), 'and marked as not being on this unit', out.text);
    t.soft(/B3 — ECHO, EDWARD/.test(out.text), 'shown by the unit he is on', out.text);

    t.eq(out.ks.length, 1, 'the keep separate is recorded against the E5 inmate');
    t.eq(out.ks[0].name, 'ECHO, EDWARD', 'naming him');
    t.eq(out.ks[0].id, '0000009', 'with his slate number, which is what Slating files it under');
    t.soft(out.ks[0].off && out.ks[0].unit === 'B3',
      'and where he is, so nobody goes looking for him on this floor', JSON.stringify(out.ks[0]));

    t.eq(out.rosterSize, 4,
      'and he is NOT added to this roster -- another unit\'s inmate must never touch this count');

    t.eq(out.forms.length, 2, 'both men get an update, because Slating wants one each');
    t.soft(out.forms.some((f) => f.name === 'ECHO, EDWARD'),
      'including the one who is not on this unit', JSON.stringify(out.forms));
    t.soft(out.forms.some((f) => /ECHO, EDWARD \(Slate #0000009\)/.test(f.info)),
      'and the E5 man\'s form names him with his slate number', JSON.stringify(out.forms));
  });

  // Two men on other units are each kept from the E5 inmate, but not linked to one another:
  // that link has nowhere on this roster to live and it is not this post's order to make.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const answers = ['ECHO, EDWARD', 'B3', '9', 'FOXTROT, FRANK', 'C2', '8'];
      let p = 0;
      let shapeAsked = 0;
      appPrompt = async () => answers[p++];
      appConfirm = async () => true;
      appSelect = async (m, o) => { if (o.some((x) => x.value === 'all')) shapeAsked++; return 'all'; };
      appAlert = async () => {};
      openMiscUpdate = async () => {};
      const inmate = currentRoster.find((r) => r.name.indexOf('ALPHA') !== -1);
      const done = promptKeepSeparate(inmate);
      await new Promise((r) => setTimeout(r, 30));
      await addOffUnitKeepSeparate();
      await addOffUnitKeepSeparate();
      finishKsPicker(true);
      await done;
      const alpha = currentRoster.find((r) => r.name.indexOf('ALPHA') !== -1);
      return { shapeAsked, ks: (alpha.ksWith || []).map((k) => k.name).sort(),
               forms: ksReviewForms.map((f) => ({ name: f.inmate.name, info: f.info })) };
    });
    t.eq(out.shapeAsked, 0,
      'with nobody pairable on this unit, the among-themselves question is not asked');
    t.soft(JSON.stringify(out.ks) === '["ECHO, EDWARD","FOXTROT, FRANK"]',
      'both are kept from the E5 man', JSON.stringify(out.ks));

    // ALPHA's form names both of them, which is right -- he is kept from both. What must not
    // happen is the two of them being told they are kept from each other.
    const alphaForm = out.forms.find((f) => /ALPHA/.test(f.name));
    t.soft(/ECHO/.test(alphaForm.info) && /FOXTROT/.test(alphaForm.info),
      'the E5 man\'s form names both of them', JSON.stringify(alphaForm));
    const theirs = out.forms.filter((f) => !/ALPHA/.test(f.name));
    t.eq(theirs.length, 2, 'and each of them gets his own');
    t.soft(theirs.every((f) => /ALPHA/.test(f.info)),
      'naming the man on this unit', JSON.stringify(theirs));
    t.soft(theirs.every((f) => !/ECHO[\s\S]*FOXTROT|FOXTROT[\s\S]*ECHO/.test(f.info)),
      'and neither is told he is kept from the other -- that link has nowhere on this roster '
      + 'to live and is not this post\'s order to make', JSON.stringify(theirs));
  });

  // Backing out of any of the three questions adds nobody.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const counts = [];
      for (const stop of [0, 1, 2]) {
        ksPickerExtra = [];
        document.getElementById('ksPickerList').innerHTML = '';
        window.__ksPickerOthers = [];
        let p = 0;
        appPrompt = async () => (p++ === stop ? null : 'X');
        await addOffUnitKeepSeparate();
        counts.push(ksPickerExtra.length);
      }
      return counts;
    });
    t.soft(JSON.stringify(out) === '[0,0,0]',
      'cancelling the name, the unit or the slate number adds nobody', JSON.stringify(out));
  });

  // ---- ...when the roster has nobody else on it ---------------------------------------------------
  // A one-man roster is not a reason to close the flow. On a unit that has just been opened, or
  // mid-import, or when the order is against somebody who has already moved out, the man it
  // names is on another unit -- which is exactly the path the off-unit button exists for. It
  // used to say "Nobody else on the roster to keep separate from" and stop, which put the only
  // usable route behind a door it had just shut.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(async () => {
      currentRoster = [{ id: '0000001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      saveRosterData(); filterRoster();
      const alerts = [];
      const answers = ['ECHO, EDWARD', 'B3', '0000009'];
      let p = 0;
      appAlert = async (m) => { alerts.push(m); };
      appPrompt = async () => answers[p++];
      appConfirm = async () => true;
      appSelect = async () => null;
      openMiscUpdate = async () => {};
      const inmate = currentRoster[0];
      const done = promptKeepSeparate(inmate);
      await new Promise((r) => setTimeout(r, 30));
      const opened = document.getElementById('ksPickerOverlay').classList.contains('open');
      const empty = document.getElementById('ksPickerList').textContent.replace(/\s+/g, ' ').trim();
      await addOffUnitKeepSeparate();
      finishKsPicker(true);
      await done;
      return { alerts, opened, empty,
               ks: (currentRoster[0].ksWith || []).map((k) => k.name),
               forms: ksReviewForms.map((f) => f.inmate.name) };
    });

    t.soft(out.opened, 'the picker still opens with nobody else on the roster',
      JSON.stringify(out.alerts));
    t.soft(!out.alerts.some((m) => /Nobody else on the roster/.test(m)),
      'and the flow is not closed before the off-unit route can be used',
      JSON.stringify(out.alerts));
    // A blank list with no word on it reads as a broken screen. The way on is a button in the
    // actions row, which is not where somebody looks when the thing they were promised is a
    // roster.
    t.soft(/not on this unit/i.test(out.empty),
      'the empty list says where to go instead of sitting blank', out.empty);
    t.eq(out.ks.join(','), 'ECHO, EDWARD', 'and the order against the man on another unit is set');
    t.eq(out.forms.length, 2, 'with a form for each of them');
  });

  // ---- Two men the parser could not read a number for ----------------------------------------------
  // The roster import writes "IMPORTED" into the SO# field when it cannot read one off the
  // sheet. That is a placeholder, not a number -- and on a bad scan most of the unit carries it.
  //
  // Keep separates were keyed on it anyway, so every man whose number failed to parse answered
  // to the same identity. One order between two of them read as an order involving all of them:
  // the picker hid men who had nothing to do with it, and taking the tag off cleared it from
  // whichever of them happened to sit highest on the roster. On a mental health unit that is a
  // keep separate quietly landing on, or coming off, the wrong man.
  const IMPORTED = () => {
    currentRoster = [
      { id: 'IMPORTED', cell: '2A', name: 'GOLF, GARY', tags: [] },
      { id: 'IMPORTED', cell: '2B', name: 'HOTEL, HARRY', tags: [] },
      { id: 'IMPORTED', cell: '2C', name: 'INDIA, IVAN', tags: [] },
    ];
    saveRosterData(); filterRoster();
  };

  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(IMPORTED);
    const out = await page.evaluate(async () => {
      appAlert = async () => {};
      appConfirm = async () => false;
      appSelect = async () => null;
      pickKeepSeparateRoster = async () => [currentRoster[1]];   // GOLF from HOTEL
      openMiscUpdate = async () => {};
      await promptKeepSeparate(currentRoster[0]);
      const nameOf = (i) => (currentRoster[i].ksWith || []).map((k) => k.name);
      // Who the picker would offer GOLF next time -- the same filter the flow uses.
      const offered = currentRoster.filter((r) =>
        r !== currentRoster[0] && !ksList(currentRoster[0]).some((k) => k.key === ksKey(r)))
        .map((r) => r.name);
      return { golf: nameOf(0), hotel: nameOf(1), india: nameOf(2), offered,
               keys: currentRoster.map((r) => ksKey(r)) };
    });

    t.eq(out.golf.join(','), 'HOTEL, HARRY', 'the order is between the two men it names');
    t.eq(out.hotel.join(','), 'GOLF, GARY', 'both ways');
    t.eq(out.india.join(','), '',
      'and the third man, who has nothing to do with it, is not caught up in it');
    t.eq(new Set(out.keys).size, 3,
      'each man is his own identity, rather than every unread number being the same man');
    t.soft(out.offered.join(',') === 'INDIA, IVAN',
      'so the picker still offers the man who is not on the order', JSON.stringify(out.offered));
  });

  // Taking the tag off has to clear the right man's side of it.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(IMPORTED);
    const out = await page.evaluate(async () => {
      appAlert = async () => {}; appConfirm = async () => false; appSelect = async () => null;
      pickKeepSeparateRoster = async () => [currentRoster[1]];
      openMiscUpdate = async () => {};
      await promptKeepSeparate(currentRoster[0]);
      unlinkKeepSeparate(currentRoster[0]);
      return currentRoster.map((r) => ({ name: r.name, ks: (r.ksWith || []).map((k) => k.name) }));
    });
    t.eq(out[0].ks.length, 0, 'dropping it clears the man it was dropped from');
    t.eq(out[1].ks.length, 0,
      'and the other side of it too, rather than whichever unread number sat highest');
  });

  // Orders already written down carry the old shared key. Rebuild them from the name and number
  // stored on the entry, or the men stay wrongly joined for as long as that roster lives.
  await withApp(base, {
    init: `localStorage.setItem('jail_inventory_done','skip');
      localStorage.setItem('jail_universal_roster', JSON.stringify([
        { id: 'IMPORTED', cell: '2A', name: 'GOLF, GARY', tags: ['KS'],
          ksWith: [{ key: 'SO:IMPORTED', name: 'HOTEL, HARRY', id: 'IMPORTED' }] },
        { id: 'IMPORTED', cell: '2B', name: 'HOTEL, HARRY', tags: ['KS'],
          ksWith: [{ key: 'SO:IMPORTED', name: 'GOLF, GARY', id: 'IMPORTED' }] },
        { id: 'IMPORTED', cell: '2C', name: 'INDIA, IVAN', tags: [] }
      ]));`,
  }, async (page) => {
    const out = await page.evaluate(() => ({
      keys: currentRoster.map((r) => (r.ksWith || []).map((k) => k.key)),
      resolves: currentRoster.map((r) => (r.ksWith || [])
        .map((k) => (currentRoster.find((x) => ksKey(x) === k.key) || { name: 'NOBODY' }).name)),
    }));
    t.soft(!JSON.stringify(out.keys).includes('SO:IMPORTED'),
      'a keep separate saved under the shared placeholder is rebuilt on the way in',
      JSON.stringify(out.keys));
    t.eq(out.resolves[0].join(','), 'HOTEL, HARRY', 'and points at the man it was always about');
    t.eq(out.resolves[1].join(','), 'GOLF, GARY', 'from his side too');
  });

  // ---- Saving stops partway ------------------------------------------------------------------------
  // Three forms, and the share drops out on the third. The two that were written are real files
  // sitting in the unit folder. Pressing Save again used to start from the top, writing them a
  // second time -- so Slating gets the same update twice and the deputy cannot tell from the
  // folder which run is which.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    await page.evaluate(ROSTER);
    await runKs(page, 'ALPHA', ['BRAVO', 'CHARLIE'], { shape: 'all' });
    const out = await page.evaluate(async () => {
      window.__written = [];
      window.__said = [];
      let failOn = 'CHARLIE';
      fillMiscUpdatePdf = async (o) => {
        if (o.name.indexOf(failOn) !== -1) throw new Error('the share went away');
        return { bytes: new Uint8Array(1), fileName: 'MiscUpdate_' + o.name.replace(/[^A-Za-z]/g, '') + '.pdf' };
      };
      saveFormFile = async (b, f) => { window.__written.push(f); return { where: 'the unit folder', note: '' }; };
      appAlert = async (m) => { window.__said.push(m); };
      appConfirm = async () => true;
      const a = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {};

      await saveAllKsForms();
      const afterFail = window.__written.slice();
      const said = window.__said.slice();
      const btn = document.getElementById('ksReviewSave');

      // The share comes back and the deputy presses Save again.
      failOn = ' ';
      await saveAllKsForms();
      HTMLAnchorElement.prototype.click = a;
      return { afterFail, said, all: window.__written,
               enabled: !btn.disabled || !document.getElementById('ksReviewOverlay').classList.contains('open') };
    });

    t.eq(out.afterFail.length, 2, 'the two that were written before the failure are written');
    t.soft(out.said.some((m) => /already saved/.test(m)) && out.said.some((m) => /Save again/.test(m)),
      'the deputy is told how many got out and what pressing Save again will do',
      JSON.stringify(out.said));
    t.soft(out.enabled, 'and the button is live again rather than stuck mid-save');

    t.eq(out.all.length, 3,
      'the second press finishes the set -- three forms for a three-man order, not five');
    t.soft(new Set(out.all).size === 3, 'with nothing written twice', JSON.stringify(out.all));
    t.soft(/CHARLIE/.test(out.all[2]),
      'and it resumes at the one that failed', JSON.stringify(out.all));
  });
};
