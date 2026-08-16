'use strict';
// response_to_aggression.html builds the U-10.128A narrative and page 1 checkbox map from
// answers the deputy gives. The whole point of it is that the report says what he said and
// nothing else -- a form that pre-attests to a medical check or a witness statement that
// never happened is worse than no form, because it is the paragraph read back to him later.
// These specs hold that line, plus the two failures that have already bitten this repo once:
// a UTC date on a night shift, and work lost because nothing was saved.

const { withApp } = require('../lib');

const APP = { file: 'response_to_aggression.html', waitForApp: false };

// Ready when the checklists have been built from the form tables.
const ready = (page) => page.waitForFunction(
  () => document.querySelectorAll('#actionsList .item').length > 0, null, { timeout: 15000 });

const set = (page, id, v) => page.evaluate(([id, v]) => {
  const el = document.getElementById(id);
  el.value = v;
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}, [id, v]);

const tick = (page, id) => page.evaluate((id) => {
  const c = document.getElementById('chk_' + id);
  if (!c.checked) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }
}, id);

const narrative = (page) => page.evaluate(() => document.getElementById('outNarrative').textContent);
const flags = (page) => page.evaluate(() => document.getElementById('flags').innerText);
const map = (page) => page.evaluate(() => document.getElementById('outMap').innerText);

exports.name = 'response to aggression -- the report says only what the deputy said';

exports.run = async (base, t) => {

  // --------------------------------------------------------------------------
  await withApp(base, APP, async (page, pageErrors) => {
    await ready(page);
    t.ok(pageErrors.length === 0, 'the app loads with no script errors', pageErrors.join('; '));

    const counts = await page.evaluate(() => ({
      actions: document.querySelectorAll('#actionsList .item').length,
      control: document.querySelectorAll('#controlList .item').length,
      factors: document.querySelectorAll('#factorsList .item').length,
      circ: document.querySelectorAll('#circumstancesList .item').length,
    }));
    // The form has fourteen subject actions and six deputy-subject factors. If either
    // number drifts, a box on the paper has no way to be checked in the app.
    t.eq(counts.actions, 14, 'all fourteen subject actions from the form are present');
    t.eq(counts.factors, 6, 'all six deputy-subject factors are present');
    t.ok(counts.circ === 8, 'all eight special circumstances are present');
    t.ok(counts.control > 15, 'the level of control table is present');
  });

  // --------------------------------------------------------------------------
  // Nothing is asserted that wasn't answered. An empty report must not claim a
  // medical evaluation, a witness statement, or force that wasn't used.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'medical', 'notrequired');
    await set(page, 'witness', 'notoffered');
    const n = await narrative(page);

    t.ok(!/SHR-CC-40/.test(n),
      'a report with no witness statement offered does not mention SHR-CC-40');
    t.ok(!/was medically assessed|referral was initiated/.test(n),
      'a report with no medical evaluation does not claim one');
    t.ok(!/charged with jail violation/.test(n),
      'a report with no violations entered does not charge any');
    t.ok(/This concludes my involvement in the incident\./.test(n),
      'the narrative still closes the way the deputy closes his');
  });

  // --------------------------------------------------------------------------
  // The reverse: an answer given must reach the report, in his wording.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'sLast', 'SAW');
    await set(page, 'sFirst', 'OUSMANE');
    await set(page, 'sSo', '0442992');
    await set(page, 'medical', 'referred_refused');
    await set(page, 'medFor', 'a post-use-of-force evaluation');
    await set(page, 'witness', 'offered_refused');
    await set(page, 'violations', '2.2, 3.2');
    const n = await narrative(page);

    t.ok(/A medical referral was initiated for a post-use-of-force evaluation, but Inmate Saw refused\./.test(n),
      'a refused medical referral is written the way he writes it');
    t.ok(/offered a Statement of Witness \(SHR-CC-40\), which he refused/.test(n),
      'a refused witness statement names the form');
    t.ok(/charged with jail violations 2\.2, 3\.2/.test(n),
      'charged violations are carried into the narrative, pluralised');

    // The page 1 profile block is typed in capitals; the narrative is prose.
    t.ok(/Inmate Saw/.test(n) && !/Inmate SAW/.test(n),
      'a name entered in capitals is cased down for the narrative');
    t.ok(/Subject: Saw, Ousmane #0442992/.test(n),
      'the narrative header carries the subject in his format');
  });

  // --------------------------------------------------------------------------
  // Every checked box must be articulated -- the form says so in its own words.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await tick(page, 'striking');
    await page.evaluate(() => { document.getElementById('txt_striking').value = ''; document.getElementById('txt_striking').dispatchEvent(new Event('input', { bubbles: true })); });
    let f = await flags(page);
    t.ok(/Checked but not articulated/.test(f) && /Striking or Kicking Deputy/.test(f),
      'a box checked with no sentence behind it is flagged by name');

    await set(page, 'txt_striking', 'Inmate Doe kicked toward my left knee as I reached for his arm.');
    f = await flags(page);
    t.ok(!/Striking or Kicking Deputy/.test(f),
      'and the flag clears once it is described');

    const n = await narrative(page);
    t.ok(/kicked toward my left knee/.test(n),
      'what he typed is what reaches the narrative, verbatim');
  });

  // --------------------------------------------------------------------------
  // Contradictions between the form type, "Force Not Used", and the force checked.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'formType', 'ir');
    await tick(page, 'ehc_joint');
    let f = await flags(page);
    t.ok(/Incident Report/.test(f) && /Response to Aggression is the form for that/.test(f),
      'hands-on control on an Incident Report is called out');

    await tick(page, 'noforce');
    f = await flags(page);
    t.ok(/"Force Not Used" is checked alongside force that was used/.test(f),
      '"Force Not Used" alongside force used is called out');
  });

  // --------------------------------------------------------------------------
  // A camera that was not running from the start is the first thing anyone asks about.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'bwcWhen', 'after');
    const f = await flags(page);
    t.ok(/no explanation/.test(f), 'a late camera with no explanation is flagged');
    const shown = await page.evaluate(() => document.getElementById('bwcWhyWrap').style.display !== 'none');
    t.ok(shown, 'and the box to explain it is revealed');

    await set(page, 'bwcId', '00:1d:96:28:f6:d4-0012831464');
    await set(page, 'bwcWhy', 'Because I was actively engaged in hands-on containment');
    const n = await narrative(page);
    t.ok(/Because I was actively engaged in hands-on containment, my Body-Worn Camera \(BWC ID: 00:1d:96:28:f6:d4-0012831464\) was manually activated immediately following the event/.test(n),
      'the explanation and the camera ID are joined into one sentence');
  });

  // --------------------------------------------------------------------------
  // The date is local. toISOString() is UTC, which after 8pm here dates a night
  // shift report to tomorrow -- on a form that goes to a supervisor.
  const FREEZE = `
    const REAL = Date;
    const FIXED = new REAL('2026-08-16T03:30:00Z').getTime();   // 23:30 on the 15th, local
    class FakeDate extends REAL {
      constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
      static now() { return FIXED; }
    }
    window.Date = FakeDate;
  `;
  await withApp(base, Object.assign({}, APP, {
    init: FREEZE,
    context: { timezoneId: 'America/New_York' },
  }), async (page) => {
    await ready(page);
    const d = await page.evaluate(() => document.getElementById('incDate').value);
    t.eq(d, '2026-08-15', 'a report started at 2330 is dated today, not tomorrow in UTC');
    const n = await narrative(page);
    t.ok(/On August 15, 2026,/.test(n), 'and the narrative opens with the same date');
  });

  // --------------------------------------------------------------------------
  // The draft survives a closed tab. A shift's report typed into a browser that
  // keeps nothing is a shift's report gone.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'sLast', 'VENSON');
    await set(page, 'incTime', '1345');
    await tick(page, 'passive');
    await set(page, 'txt_passive', 'Venson went dead weight in the doorway.');
    await page.waitForTimeout(700);   // the save is debounced

    await page.reload({ waitUntil: 'load' });
    await ready(page);
    const back = await page.evaluate(() => ({
      last: document.getElementById('sLast').value,
      time: document.getElementById('incTime').value,
      ticked: document.getElementById('chk_passive').checked,
      text: document.getElementById('txt_passive').value,
      open: document.getElementById('item_passive').classList.contains('on'),
    }));
    t.eq(back.last, 'VENSON', 'the subject survives a reload');
    t.eq(back.time, '1345', 'the time survives a reload');
    t.ok(back.ticked, 'a checked box survives a reload');
    t.eq(back.text, 'Venson went dead weight in the doorway.', 'and the sentence behind it survives too');
    t.ok(back.open, 'and its sentence is still showing, not hidden behind a closed box');
  });

  // --------------------------------------------------------------------------
  // Unticking must never destroy writing. A mis-click should not cost a paragraph.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await tick(page, 'oc');
    await set(page, 'txt_oc', 'A two-second burst of OC was deployed through the food trap after a verbal warning.');
    await page.evaluate(() => {
      const c = document.getElementById('chk_oc');
      c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const kept = await page.evaluate(() => document.getElementById('txt_oc').value);
    t.ok(/two-second burst of OC/.test(kept), 'unticking a box keeps what was written in it');
    const n = await narrative(page);
    t.ok(!/two-second burst of OC/.test(n),
      'but an unticked box contributes nothing to the report');
  });

  // --------------------------------------------------------------------------
  // The page 1 map reflects the answers and nothing more. The old draft of this
  // app hardcoded "Refusing to Move" and "Multiple Deputies" on every report.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await tick(page, 'nocmd');
    const m = await map(page);
    t.ok(/\[X\] Not Responding to Commands/.test(m), 'a checked action appears on the map');
    t.ok(!/Refusing to Move/.test(m), 'an unchecked action does not appear on the map');
    t.ok(!/Multiple Deputies/.test(m), 'no factor is asserted that was not checked');

    // Injury lines follow the injury fields, not a default.
    t.ok(/\[X\] No Injury Reported/.test(m), 'no injuries entered reads as No Injury Reported');
    await set(page, 'injSubject', 'Abrasion to left wrist');
    const m2 = await map(page);
    t.ok(/\[X\] Injury to Subject/.test(m2) && !/No Injury Reported/.test(m2),
      'entering a subject injury flips the header box');
  });

  // --------------------------------------------------------------------------
  // A scenario preset must not make the narrative say the same thing twice. The
  // boxes cover each other in a chain -- a final order articulates "not responding
  // to commands", which in turn articulates "deputy presence" -- so the suggested
  // sentences have to be filled in dependency order, not preset order.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'sLast', 'SAW');
    await set(page, 'assist', 'Deputy Ty Payne #1531');
    await set(page, 'supervisor', 'Sgt. Jordan Riley (S-132)');
    await set(page, 'scenario', 'cell_move');
    await page.waitForTimeout(200);

    const n = await narrative(page);
    t.ok(/verbal communications with Inmate Saw through the food trap/.test(n),
      'the preset writes the sentence about what was attempted');
    t.ok(!/was given multiple direct verbal orders and did not comply/.test(n),
      'and does not then repeat it as a second sentence saying the same thing');

    // Both boxes are still checked -- they belong on page 1 either way.
    const both = await page.evaluate(() => ({
      nocmd: document.getElementById('chk_nocmd').checked,
      presence: document.getElementById('chk_presence').checked,
    }));
    t.ok(both.nocmd && both.presence, 'both boxes stay checked for the page 1 map');
    t.ok(!/Checked but not articulated/.test(await flags(page)),
      'and neither is flagged, because a sentence already covers them');
  });

  // --------------------------------------------------------------------------
  // A suggested sentence left with its blanks in it must not go out quietly.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await set(page, 'scenario', 'cell_move');
    await page.waitForTimeout(200);
    t.ok(/still has blanks/.test(await flags(page)),
      'blanks left in a suggested sentence are flagged');

    await set(page, 'context', 'Maintenance was on the floor and Inmate Saw required relocation to cell E5-04B.');
    t.ok(!/still has blanks/.test(await flags(page)), 'and the flag clears once they are filled');
  });

  // --------------------------------------------------------------------------
  // Effective / ineffective is carried through, because the form scores it.
  await withApp(base, APP, async (page) => {
    await ready(page);
    await tick(page, 'oc');
    await page.evaluate(() => {
      const r = document.querySelector('input[name="ei_oc"][value="I"]');
      r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const m = await map(page);
    t.ok(/Use of OC Spray\s+I/.test(m), 'an ineffective application is scored I on the map');
  });
};
