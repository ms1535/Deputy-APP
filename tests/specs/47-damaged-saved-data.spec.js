'use strict';
// What the app does when what it saved last shift is not what it gets back.
//
// Every list in here is JSON in browser storage, and browser storage is not a database. A
// backup restored from the wrong file, a copy that ran out of quota halfway through a write, a
// key edited by hand to get somebody out of a jam -- any of them can hand back an object where
// the app expects a list. `JSON.parse(saved) || []` does not catch that: an object is truthy,
// so it sails through, and the first `.filter` on it throws.
//
// It throws during startup, which is the part that matters. The deputy sees the loading veil
// and nothing else, forever, with a shift about to start and no way to tell whether the app is
// slow or dead. The unit still has to be walked either way.
//
// So: a damaged value costs you that list, and only that list. And if startup fails anyway,
// it fails visibly, with somewhere to go.

const { withApp } = require('../lib');

// The veil is taken down on a timer once startup finishes, so "is it gone yet" asked the
// instant the app becomes callable is asking too early. What matters is that it lifts at all.
const veilLifts = (page) => page.waitForFunction(() => {
  const o = document.getElementById('loadingOverlay');
  return !o || getComputedStyle(o).display === 'none';
}, null, { timeout: 8000 }).then(() => true).catch(() => false);

// Each of these is the wrong shape for the key it is written to.
const POISON = `
  localStorage.setItem('jail_inventory_done', 'skip');
  localStorage.setItem('jail_appointments', '{"1":{"dueMs":1}}');
  localStorage.setItem('jail_universal_roster', '{"0":{"cell":"1A","name":"WHO, EVER"}}');
  localStorage.setItem('jail_search_history', '"not a list"');
  localStorage.setItem('jail_search_targets', '{"cell":"1A"}');
  localStorage.setItem('jail_conduct_notices', '17');
  localStorage.setItem('jail_violation_uses', '["3.1","3.1"]');
  localStorage.setItem('jail_known_inmates', '[{"tags":[]}]');
`;

exports.name = 'a saved list that comes back the wrong shape';

exports.run = async (base, t) => {
  // ---- The app still starts, and every list is still a list ------------------------------------
  await withApp(base, { init: POISON, waitForApp: false }, async (page, pageErrors) => {
    const started = await page.waitForFunction(() => typeof window.toggleAccordion === 'function',
      null, { timeout: 15000 }).then(() => true).catch(() => false);
    t.ok(started, 'the app starts with every saved list damaged at once',
      'startup never finished -- this is the permanent loading veil');

    const shapes = await page.evaluate(() => {
      const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
      return {
        appointments: Array.isArray(appointments),
        roster: Array.isArray(currentRoster),
        searchHistory: Array.isArray(searchHistory),
        searchTargets: Array.isArray(dailySearchTargets),
        notices: Array.isArray(conductNotices),
        vioUses: plain(vioUses),
        knownInmates: plain(knownInmates),
      };
    });
    for (const [what, ok] of Object.entries(shapes)) {
      t.soft(ok, `${what} comes back usable rather than as the damaged value`, JSON.stringify(shapes));
    }

    // Startup surviving is not the same as the app working. Draw the screens that read those
    // lists, because a bad shape that got through would throw here instead.
    const drew = await page.evaluate(() => {
      try {
        renderRoster(); renderAppointments(); renderLog();
        return '';
      } catch (e) { return (e && e.message) || String(e); }
    });
    t.eq(drew, '', 'and the screens that read them still draw');

    t.soft(await veilLifts(page), 'with the loading veil taken down rather than left up');

    t.soft(pageErrors.length === 0, 'and nothing thrown on the way in', pageErrors[0]);
  });

  // ---- A browser that will not hand its storage over --------------------------------------------
  // file:// pages are one origin as far as Chromium is concerned, and a policy that blocks
  // storage for them blocks it for this app. A denied read is not a reason to refuse to start:
  // the app is still a round timer, a count and a log for the shift in front of you.
  const DENIED = `
    Object.defineProperty(Storage.prototype, 'getItem', {
      configurable: true,
      value: function () { const e = new Error('denied'); e.name = 'SecurityError'; throw e; },
    });
  `;
  await withApp(base, { init: DENIED, waitForApp: false }, async (page) => {
    const started = await page.waitForFunction(() => typeof window.toggleAccordion === 'function',
      null, { timeout: 15000 }).then(() => true).catch(() => false);
    t.ok(started, 'the app starts when the browser refuses every read',
      'a blocked read stranded startup');
    t.soft(await veilLifts(page), 'and gets past the loading veil');
  });

  // ---- When it cannot start, it says so ----------------------------------------------------------
  // The one thing that must never happen is a veil that sits there. Whatever went wrong, the
  // deputy needs to know the app is not coming up, so he stops waiting and picks up the paper.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page) => {
      // Let startup finish first. In the real failure there is no timer to race, because the
      // line that schedules it is the last one in init and never runs -- but here init worked,
      // so waiting for the veil to come down is what makes this about the failure screen.
      await veilLifts(page);
      const shown = await page.evaluate(() => {
        showStartupFailure(new Error('deliberate, from the spec'));
        const o = document.getElementById('loadingOverlay');
        return { text: o.textContent, display: getComputedStyle(o).display,
                 opacity: getComputedStyle(o).opacity };
      });
      t.soft(/COULD NOT START/i.test(shown.text), 'the veil says the app failed rather than sitting blank',
        shown.text);
      t.soft(/backup/i.test(shown.text), 'and points at the backup, which is the thing that saves the data',
        shown.text);
      t.soft(shown.display !== 'none' && shown.opacity !== '0',
        'and is actually on screen', JSON.stringify(shown));
    });
};
