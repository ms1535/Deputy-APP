'use strict';
// "Today it failed to pull the inmate roster or visits after I let it sit for a bit."
//
// The browser drops the folder permission while the app sits. The quiet roster and visit
// checks cannot raise the Allow box, and they returned without a word -- so nothing on
// screen said why the pull never happened, and the hourly timer was the only retry. These
// specs hold: the pull says the drive needs Allow (and the reconnect bar appears), and
// coming back to the window runs the pulls again instead of waiting for a timer.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

const SETUP = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  (${FAKE_SHARE.toString()})();`;

exports.name = 'roster and visit pulls after the app sat: say so when Allow lapsed, retry on return';

exports.run = async (base, t) => {
  await withApp(base, { init: SETUP }, async (page) => {
    await page.evaluate(() => {
      window.__share.__dirs['Housing - Diet - Visits'] = { name: 'Housing - Diet - Visits', kind: 'directory',
        entries: async function* () {} };
    });
    await linkFakeShare(page);

    // The permission lapses while the app sits.
    await page.evaluate(() => { window.__share.queryPermission = async () => 'prompt'; });
    await page.evaluate(async () => { await checkVisitFolder({ quiet: true }); await checkRosterFolder(); });
    let r = await page.evaluate(() => ({
      visits: document.getElementById('visitDriveNote').textContent,
      roster: document.getElementById('rosterDriveNote').textContent,
      bar: getComputedStyle(document.getElementById('reconnectBar')).display,
    }));
    t.ok(/needs Allow/.test(r.visits), 'the visit pull says the drive needs Allow', r.visits);
    t.ok(/needs Allow/.test(r.roster), 'the roster pull says the drive needs Allow', r.roster);
    t.eq(r.bar, 'block', 'and the reconnect bar is up, where the Allow can be pressed');

    // Back at the window with the permission restored: the pulls run without waiting for a timer.
    await page.evaluate(() => {
      window.__share.queryPermission = async () => 'granted';
      window.__pulls = 0;
      const v = window.checkVisitFolder; window.checkVisitFolder = async (o) => { window.__pulls++; return v(o); };
      driveFeedsLast = 0;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.__pulls > 0, null, { timeout: 4000 }).catch(() => {});
    t.ok(await page.evaluate(() => window.__pulls > 0), 'coming back to the window pulls again straight away');
  });
};
