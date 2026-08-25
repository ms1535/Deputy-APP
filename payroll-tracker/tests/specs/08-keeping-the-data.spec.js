'use strict';
// What this app holds is a year of somebody's hours and a record of what they were paid. There
// is no server and no account: if the browser loses it, it is gone, and the only thing standing
// between a deputy and that is the app not making it worse.
//
// Three rules, each of which has been got wrong somewhere before:
//
//   * saved data that will not parse is KEPT, under another name, and the app says so. The
//     instinct is to overwrite the bad copy with a fresh empty one so the app starts -- which
//     destroys the only copy of the data at the exact moment somebody needs it recovered.
//   * a save that fails has to say so. Silence means a shift's hours are typed into a page that
//     is keeping none of them, and nobody finds out until the browser is closed.
//   * an older backup restores without losing whatever the newer version added. A field the old
//     file has never heard of gets its default, rather than the whole save being rejected.

const { withApp, seed } = require('../lib');

exports.name = 'damaged data is kept, a failed save is not silent, an old backup still restores';

exports.run = async (base, t) => {
  // ---- saved data that will not parse ---------------------------------------------------
  await withApp(base, {
    init: `localStorage.setItem('jak_payroll_state', '{"pay":{"baseRate":53.78,,,BROKEN');`,
  }, async (page, pageErrors) => {
    const kept = await page.evaluate(() => {
      const keys = Object.keys(localStorage).filter((k) => k.indexOf('_damaged_') > 0);
      return { keys, text: keys.length ? localStorage.getItem(keys[0]) : '' };
    });
    t.soft(kept.keys.length === 1, 'the damaged save is kept under a second name, not thrown away',
      JSON.stringify(Object.keys(await page.evaluate(() => Object.assign({}, localStorage)))));
    t.soft(/BROKEN/.test(kept.text), 'and it is kept whole, so somebody can pick it apart');

    // The app still has to come up -- refusing to start leaves a deputy with no way to reach
    // the backup restore, which is the one thing that would fix it.
    const alive = await page.evaluate(() => typeof buildPeriod === 'function' && !!document.getElementById('pane-period').innerHTML);
    t.soft(alive, 'the app still starts, so Setup and the restore are reachable');
    t.soft(pageErrors.length === 0, 'and nothing threw on the way up', pageErrors[0]);
  });

  // ---- a save that cannot be written ----------------------------------------------------
  await withApp(base, { init: seed({ daysOffGroup: 'S/S' }) }, async (page) => {
    const told = await page.evaluate(() => {
      let shouted = null;
      window.alert = (m) => { shouted = m; };
      localStorage.setItem = () => { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; };
      const ok = saveState();
      return { ok, shouted };
    });
    t.softEq(told.ok, false, 'a save that fails reports that it failed');
    t.soft(told.shouted && /would not save/i.test(told.shouted),
      'and the deputy is told, in words, that nothing is being kept', String(told.shouted));
    t.soft(told.shouted && /backup/i.test(told.shouted),
      'and told what to do about it before closing the page');
  });

  // ---- an old backup, missing everything added since ------------------------------------
  await withApp(base, {}, async (page, pageErrors) => {
    const after = await page.evaluate(() => {
      // A save from an earlier version: hours and a rate, and none of the rest.
      state = migrate({
        pay: { baseRate: 40, anchorPeriodEnd: '2026-08-09', daysOffGroup: 'S/S', hoursPerDay: 8 },
        days: { '2026-08-03': { entries: [{ code: 'OT1.5', hours: 6 }] } },
      });
      const p = buildPeriod('2026-08-09');
      return {
        rate: state.pay.baseRate,
        kept: (p.lines.find((l) => l.code === 'OT1.5') || {}).hours,
        deductions: state.deductions.length,
        tiers: state.contract.vacationTiers.length,
        adjust: typeof state.periodAdjust,
        stubs: Array.isArray(state.stubs),
        periods: state.pay.periodsPerYear,
      };
    });
    t.softEq(after.rate, 40, 'what the old file did say is kept');
    t.softEq(after.kept, 6, 'including the hours, which are the part that matters');
    t.soft(after.deductions > 0, 'and what it did not say gets the current defaults');
    t.soft(after.tiers > 0, 'the contract table included');
    t.softEq(after.adjust, 'object', 'a field added since the file was written is there and usable');
    t.softEq(after.stubs, true, 'and so is the stub list');
    t.softEq(after.periods, 26, 'settings with a sensible default get it rather than zero');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
