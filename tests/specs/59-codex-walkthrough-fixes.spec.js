'use strict';
// Six faults from Codex's walkthrough of build 2026-09-20.3, each confirmed against the code
// before it was fixed.
//
// 1. COMPLETE ROUND with Meds still running ended the med pass with no refusal checklist -- and
//    with Trays still running, no tray-pass line and no trays-and-trash step.
// 2. A refusal checklist open when the app was closed was simply gone: pass completed, refusals
//    never asked for.
// 3. ADD on the haircut list with the placeholder chosen added the first man on the roster
//    (Number('') is 0).
// 4. Haircut requests were matched on SO number alone, so two men both "N/A" were one man: the
//    second could not be added, and REMOVE took both off.
// 5. An open haircut list did not follow the roster -- somebody released stayed on it.
// 6. Saved escorts, visits, rec, cleaning supplies and the movement sheet still loaded with a
//    bare JSON.parse, so `{}` in any of them broke its panel.

const { withApp, answerBodyCam } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster', JSON.stringify([
    { id: '0441001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: 'N/A', cell: '1B', name: 'BRAVO, BEN', tags: [] },
    { id: 'N/A', cell: '1C', name: 'CHARLIE, CARL', tags: [] }]));`;

const MID_SHIFT = () => {
  lastRoundCompleteTime = new Date(Date.now() - 20 * 60000);
  deadline = Date.now() + 30 * 60000;
  saveState();
};
const checklistOpen = (page) => page.evaluate(() => document.getElementById('medRefusalOverlay').classList.contains('open'));
const logText = (page) => page.evaluate(() => log.map((e) => e.text || e.type).join(' | '));

exports.name = 'fixes from the Codex walkthrough';

exports.run = async (base, t) => {
  // ---- 1. COMPLETE ROUND ends a running med pass properly ------------------------------------
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    await page.evaluate(MID_SHIFT);
    await page.evaluate(() => { handleToggle('MEDS'); handleToggle('TRAYS'); });
    t.eq(await page.evaluate(() => isOnRound && isMedsActive && isTraysActive), true, 'meds and trays running, round open');
    await page.evaluate(() => { toggleRound({ skipInventoryPrompt: true }); });
    await page.waitForTimeout(100);
    t.ok(await checklistOpen(page), 'COMPLETE ROUND with Meds running opens the refusal checklist');
    let text = await logText(page);
    t.ok(/MED PASS COMPLETED/.test(text), 'and the med pass is logged as completed', text);
    t.ok(/TRAY PASS COMPLETED WITH FLOOR CARDS/.test(text), 'a tray pass still running gets its line too', text);
    t.eq(await page.evaluate(() => traysAwaitingPickup), true, 'and the trays-and-trash step is still owed');
    t.ok(await page.evaluate(() => !!localStorage.getItem('jail_med_refusals_pending')), 'the owed checklist is written down while it is open');
    await page.evaluate(() => finishMedRefusalPicker(false));
    await page.waitForTimeout(50);
    text = await logText(page);
    t.ok(/MED PASS -- NO REFUSALS/.test(text), 'answering it logs the refusals as before', text);
    t.eq(await page.evaluate(() => localStorage.getItem('jail_med_refusals_pending')), null, 'and clears the owed checklist');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });

  // ---- 2. A checklist open at reload comes back ------------------------------------------------
  await withApp(base, { init: INIT }, async (page) => {
    await page.evaluate(MID_SHIFT);
    await page.evaluate(() => { handleToggle('MEDS'); });
    await page.evaluate(() => { handleToggle('MEDS'); });     // finish: checklist opens
    await page.waitForTimeout(100);
    t.ok(await checklistOpen(page), 'finishing Meds opens the checklist');
    await page.reload();
    await page.waitForFunction(() => typeof window.toggleAccordion === 'function');
    await page.waitForFunction(() => document.getElementById('medRefusalOverlay').classList.contains('open'), null, { timeout: 5000 })
      .catch(() => {});
    t.ok(await checklistOpen(page), 'reloaded with the checklist open: it comes straight back');
    await page.evaluate(() => {
      document.querySelector('#medRefusalList input[value="1"]').checked = true;
      finishMedRefusalPicker(true);
    });
    await page.waitForTimeout(50);
    const text = await logText(page);
    t.ok(/MEDICATION REFUSAL -- 1B BRAVO, BEN \(checklist reopened after the app was closed\)/.test(text),
      'and the refusal is recorded, saying the checklist was reopened', text);
  });

  // ---- 3, 4, 5. Haircuts -----------------------------------------------------------------------
  await withApp(base, { init: INIT }, async (page) => {
    const r = await page.evaluate(async () => {
      const said = [];
      appAlert = async (m) => { said.push(m); };
      renderHaircuts();
      const sel = document.getElementById('haircutInmate');
      const pick = (name) => { sel.value = String(currentRoster.findIndex((x) => x.name === name)); };
      const out = {};
      sel.value = '';
      await addHaircutInmate();
      out.blank = { n: haircutList.length, said: said.slice() };
      pick('BRAVO, BEN'); await addHaircutInmate();
      pick('CHARLIE, CARL'); await addHaircutInmate();
      out.both = haircutList.map((x) => x.name);
      pick('BRAVO, BEN'); await addHaircutInmate();
      out.dup = { n: haircutList.length, said: said[said.length - 1] };
      removeHaircutInmate(haircutList.find((x) => x.name === 'BRAVO, BEN').key);
      out.afterRemove = haircutList.map((x) => x.name);
      // Released: off the roster, and the open list follows straight away.
      currentRoster = currentRoster.filter((x) => x.name !== 'CHARLIE, CARL');
      saveRosterData();
      out.shown = document.getElementById('haircutList').textContent;
      return out;
    });
    t.ok(r.blank.n === 0 && /Choose an inmate/.test(r.blank.said.join(' ')), 'ADD with nothing chosen adds nobody', JSON.stringify(r.blank));
    t.eq(JSON.stringify(r.both), JSON.stringify(['BRAVO, BEN', 'CHARLIE, CARL']), 'two men both "N/A" are two requests');
    t.ok(r.dup.n === 2 && /already on the haircut list/.test(r.dup.said || ''), 'the same man twice is still refused', JSON.stringify(r.dup));
    t.eq(JSON.stringify(r.afterRemove), JSON.stringify(['CHARLIE, CARL']), 'REMOVE takes off only the row it is on');
    t.ok(!/CHARLIE/.test(r.shown), 'somebody released comes off an open haircut list at once', r.shown);
  });

  // ---- 6. Damaged saved lists ------------------------------------------------------------------
  await withApp(base, { init: INIT + `
      localStorage.setItem('jail_active_escorts', '{}');
      localStorage.setItem('jail_video_visits', '{}');
      localStorage.setItem('jail_movement_log', '[null]');
      localStorage.setItem('jail_active_rec', '{"a":1}');
      localStorage.setItem('jail_active_clean', '[{"items":null}]');` + answerBodyCam },
    async (page, pageErrors) => {
      const r = await page.evaluate(() => {
        const errs = [];
        for (const f of [renderActiveEscorts, renderVisits, renderRecTracker, renderCleanTracker, updateFloorOutSummary]) {
          try { f(); } catch (e) { errs.push(f.name + ': ' + e.message); }
        }
        return { errs, shapes: [Array.isArray(activeEscorts), Array.isArray(visits), movementLog.length, activeRec.length, activeClean.length] };
      });
      t.eq(r.errs.join(' | '), '', 'the escort, visit, rec and supply panels all draw with damaged saved data');
      t.eq(JSON.stringify(r.shapes), JSON.stringify([true, true, 0, 0, 0]), 'each damaged list comes back empty and the right shape');
      t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
    });
};
