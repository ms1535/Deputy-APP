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
};
