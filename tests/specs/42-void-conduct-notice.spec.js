'use strict';
// "Testing out the app doing fake jail violations, they are unable to be cleared, so it's
//  stuck and the real inmate didn't do anything."
//
// conductNotices was pushed to and never anything else -- there was no code path anywhere in
// the app that took one back off, and Reset Shift does not touch them. Only Start Fresh, which
// wipes the whole app, would.
//
// That is bad on its own, but the sharp end is the arithmetic. rollupFor counts notices in the
// last thirty days, and three Class 4s in that window is what supports a 3.1 charge. So three
// practice notices made the panel tell the next deputy, about a man who had done nothing:
//
//     DOE, JOHN has 3 Class 4 violations in the last 30 days -- the next one supports 3.1
//
// with an "Add 3.1" button next to it. Fake data escalating a real charge. Everything below
// exists to make sure a notice taken off can never do that again.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// Three Class 4 notices against one man, which is exactly the rollup threshold.
//
// Seeded only if nothing is there. The init script runs again on every page load, so an
// unconditional seed would quietly put the notices back on reload and the persistence check
// at the bottom would pass no matter what the app did.
const THREE = (extra) => seeded(`if (!localStorage.getItem('jail_conduct_notices')) {
  localStorage.setItem('jail_conduct_notices', JSON.stringify([
  { id: 'V1', at: Date.now() - 3 * 86400000, key: 'SO:2601111', name: 'DOE, JOHN', so: '2601111',
    codes: ['4.15'], file: 'ConductNotice_DOE_1.pdf' },
  { id: 'V2', at: Date.now() - 2 * 86400000, key: 'SO:2601111', name: 'DOE, JOHN', so: '2601111',
    codes: ['4.5'], file: 'ConductNotice_DOE_2.pdf' },
  { id: 'V3', at: Date.now() - 86400000, key: 'SO:2601111', name: 'DOE, JOHN', so: '2601111',
    codes: ['4.2'], file: 'ConductNotice_DOE_3.pdf' }
  ]));
  localStorage.setItem('jail_violation_uses', JSON.stringify({'4.15':1,'4.5':1,'4.2':1}));
}
${extra || ''}`);

const panel = (page) => page.evaluate(() => {
  renderViolationPanel();
  return {
    alerts: document.getElementById('vioAlerts').textContent.replace(/\s+/g, ' ').trim(),
    history: document.getElementById('vioHistory').textContent.replace(/\s+/g, ' ').trim(),
    today: document.getElementById('vioShiftCount').textContent,
    rows: document.querySelectorAll('#vioHistory .list-item').length,
    voided: document.querySelectorAll('#vioHistory .list-item.vio-voided').length,
    takeOffs: document.querySelectorAll('#vioHistory button').length,
    rollup: JSON.stringify(rollupFor('SO:2601111')),
  };
});

// One press of TAKE OFF, answering the reason picker with `pick`.
const takeOff = (page, id, pick, typed) => page.evaluate(async (a) => {
  window.__said = [];
  appSelect = async (m, o, title) => { window.__said.push(title); return a.pick; };
  appPrompt = async () => a.typed;
  appAlert = async (m) => { window.__said.push(m); };
  await voidConductNotice(a.id);
  return {
    said: window.__said,
    notices: conductNotices.map((n) => ({ id: n.id, voided: !!n.voidedAt, why: n.voidReason })),
    uses: JSON.parse(JSON.stringify(vioUses)),
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, { id, pick, typed: typed == null ? null : typed });

exports.name = 'a conduct notice can be taken back off';

exports.run = async (base, t) => {
  // ---- The state the deputy was stuck in ---------------------------------------------------
  await withApp(base, { init: THREE() }, async (page, pageErrors) => {
    const before = await panel(page);
    t.eq(before.rows, 3, 'three notices on the list');
    t.soft(/3 Class 4 violations in the last 30 days/.test(before.alerts),
      'and the panel is telling the next deputy he is at the 3.1 threshold', before.alerts);
    t.soft(/supports 3\.1/.test(before.alerts),
      'naming the charge it would support', before.alerts);
    t.soft(before.rollup !== 'null', 'with the rollup live', before.rollup);
    t.soft(before.takeOffs === 3, 'every row has a way off it -- the thing that did not exist',
      String(before.takeOffs));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- A test entry comes off completely ---------------------------------------------------
  // Nothing happened, so there is no record to preserve, and a struck-through practice row
  // sitting on a real man's history for a month is its own small lie.
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await takeOff(page, 'V3', 'test');
    t.eq(out.notices.length, 2, 'a test entry is gone, not struck through');
    t.soft(!out.notices.some((n) => n.id === 'V3'), 'and it is that one that went',
      JSON.stringify(out.notices));
    t.soft(/CONDUCT NOTICE REMOVED -- TEST ENTRY: DOE, JOHN \(SO# 2601111\) -- 4\.2/
      .test(out.events.join('|')),
      'the log says what came off and that it was a test -- taking something off a record is '
      + 'itself a thing that has to be on the record', out.events.slice(-1)[0]);

    // The whole point.
    const after = await panel(page);
    t.soft(!/3 Class 4 violations/.test(after.alerts),
      'and the man is no longer being counted towards a 3.1 he never earned', after.alerts);
    t.eq(after.rollup, 'null', 'the rollup is off');
    t.eq(after.rows, 2, 'two notices left on the list');
  });

  // Three tests in a row leaves nothing behind and nothing counting.
  await withApp(base, { init: THREE() }, async (page) => {
    for (const id of ['V1', 'V2', 'V3']) await takeOff(page, id, 'test');
    const after = await panel(page);
    t.eq(after.rows, 0, 'a practice run can be cleared out entirely');
    t.soft(/No conduct notices/.test(after.history), 'and the list says so plainly', after.history);
    t.eq(after.today, '0', 'with nothing counted today');
  });

  // ---- A real notice on the wrong man is VOIDED, not vanished --------------------------------
  // It happened. The app's rule elsewhere is fix the mistake, don't hide it.
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await takeOff(page, 'V2', 'wrong');
    t.eq(out.notices.length, 3, 'the notice stays on the list');
    const v = out.notices.find((n) => n.id === 'V2');
    t.soft(v && v.voided, 'marked voided rather than deleted', JSON.stringify(v));
    t.soft(v && /Wrong inmate/.test(v.why || ''), 'with the reason on it', v && v.why);
    t.soft(/CONDUCT NOTICE VOIDED: DOE, JOHN \(SO# 2601111\) -- 4\.5 -- Wrong inmate/
      .test(out.events.join('|')),
      'and the log names the man, the charge and why', out.events.slice(-1)[0]);

    const after = await panel(page);
    t.eq(after.rows, 3, 'still three rows');
    t.eq(after.voided, 1, 'one of them struck through');
    t.soft(/VOID — Wrong inmate/.test(after.history),
      'saying so on the row, so nobody wonders later whether it was ever written',
      after.history);
    t.eq(after.takeOffs, 2, 'and a voided row has no TAKE OFF on it -- it is already off');

    // Voided is not a fact about the inmate any more.
    t.eq(after.rollup, 'null', 'a voided notice does not count towards a rollup');
    t.soft(!/3 Class 4 violations/.test(after.alerts),
      'and cannot escalate a charge', after.alerts);
  });

  // ---- The counts that must all agree ----------------------------------------------------------
  // Three places count notices, and a notice that is off has to be off all three or the screen
  // contradicts itself.
  //
  // Both seeded at "now" rather than an hour or two back: "written today" is counted from
  // midnight, so an offset that is comfortably today at teatime is yesterday at half one in the
  // morning -- and the suite runs at every hour there is.
  await withApp(base, {
    init: seeded(`localStorage.setItem('jail_conduct_notices', JSON.stringify([
      { id: 'V1', at: Date.now(), key: 'SO:1', name: 'DOE, JOHN', so: '1', codes: ['4.2'] },
      { id: 'V2', at: Date.now() - 1000, key: 'SO:1', name: 'DOE, JOHN', so: '1', codes: ['4.5'] }
    ]));`),
  }, async (page) => {
    t.eq((await panel(page)).today, '2', 'two written today');
    await takeOff(page, 'V1', 'error');
    const after = await panel(page);
    t.eq(after.today, '1', 'voiding one takes it off today\'s count as well');
    t.eq(after.rows, 2, 'while it stays visible on the list');
  });

  // ---- The form is not in the app ---------------------------------------------------------------
  // The PDF went to the unit folder and possibly to a sergeant. A page cannot reach either, and
  // a screen that goes quiet implies it undid something it did not.
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await takeOff(page, 'V1', 'error');
    t.soft(out.said.some((s) => /still in the unit folder/.test(String(s))),
      'taking it off says the form itself is still out there', JSON.stringify(out.said));
    t.soft(out.said.some((s) => /ConductNotice_DOE_1\.pdf/.test(String(s))),
      'and names the file, so it can be found', JSON.stringify(out.said));
  });

  // ---- Backing out changes nothing ---------------------------------------------------------------
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await page.evaluate(async () => {
      appSelect = async () => null;
      appAlert = async () => {};
      await voidConductNotice('V1');
      return { n: conductNotices.length, voided: conductNotices.filter((x) => x.voidedAt).length,
               events: log.filter((e) => /CONDUCT NOTICE/.test(e.text || '')).length };
    });
    t.eq(out.n, 3, 'cancelling the reason leaves all three');
    t.eq(out.voided, 0, 'none of them voided');
    t.eq(out.events, 0, 'and nothing written to the log');
  });

  // "Other reason..." with nothing typed is the same as backing out.
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await takeOff(page, 'V1', '__other', null);
    t.soft(!out.notices.some((n) => n.voided), 'an empty other-reason does not void anything',
      JSON.stringify(out.notices));
    const typed = await takeOff(page, 'V1', '__other', 'sergeant tore it up');
    const v = typed.notices.find((n) => n.id === 'V1');
    t.soft(v && v.voided && v.why === 'sergeant tore it up',
      'and a typed reason is kept word for word', JSON.stringify(v));
  });

  // ---- Notices written before any of this existed ------------------------------------------------
  // They have no id, so nothing could address them -- and they are exactly the ones somebody
  // needs to reach, because they are the old ones nobody could shift.
  await withApp(base, {
    init: seeded(`localStorage.setItem('jail_conduct_notices', JSON.stringify([
      { at: Date.now() - 86400000, key: 'SO:9', name: 'OLD, ONE', so: '9', codes: ['4.1'] }
    ]));`),
  }, async (page) => {
    const ids = await page.evaluate(() => conductNotices.map((n) => n.id));
    t.soft(ids.length === 1 && !!ids[0], 'an old notice is given an id on the way in',
      JSON.stringify(ids));
    const p = await panel(page);
    t.eq(p.takeOffs, 1, 'so it has a TAKE OFF button like any other');

    const gone = await takeOff(page, ids[0], 'test');
    t.eq(gone.notices.length, 0, 'and it can actually be taken off');
  });

  // ---- The charge favourites --------------------------------------------------------------------
  // The chips row is "what do you charge most often". A charge coming back off was not one.
  await withApp(base, { init: THREE() }, async (page) => {
    const out = await takeOff(page, 'V3', 'test');
    t.eq(out.uses['4.2'], 0, 'taking a notice off decrements what it counted towards');
    t.eq(out.uses['4.5'], 1, 'and leaves the others alone');
  });

  // ---- It survives the app being closed -----------------------------------------------------------
  await withApp(base, { init: THREE() }, async (page) => {
    await takeOff(page, 'V1', 'wrong');
    await takeOff(page, 'V2', 'test');
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderViolationPanel === 'function');
    const after = await panel(page);
    t.eq(after.rows, 2, 'the removed one is still gone after a reload');
    t.eq(after.voided, 1, 'and the voided one is still struck through');
    t.soft(/VOID — Wrong inmate/.test(after.history), 'with its reason intact', after.history);
  });
};
