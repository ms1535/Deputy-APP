'use strict';
// "No cross-tab sync -- two tabs on the same unit computer can silently clobber each other."
//
// Confirmed. Both windows share one browser storage; each held its own copy of the shift in
// memory and wrote it back, so whichever saved last won. The post lease only kept the second
// one off the SHARE, and only with a folder linked. Now one window runs the post: a second one
// covers itself, writes nothing and sounds nothing, and can take the post over -- at which point
// the first stops the same way.
//
// Also here: every pdf.js open passes isEvalSupported: false (CVE-2024-4367, pdf.js 2.16).

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;
const standby = (p) => p.evaluate(() => ({ flag: standbyCopy, shown: document.getElementById('standbyOverlay').classList.contains('open') }));
const ready = (p) => p.waitForFunction(() => typeof window.toggleAccordion === 'function', null, { timeout: 15000 });

exports.name = 'one window at a time on one computer';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (first, pageErrors) => {
    t.eq(JSON.stringify(await standby(first)), JSON.stringify({ flag: false, shown: false }), 'the first window runs the post');

    // A round logged in the first window.
    await first.evaluate(() => { log.push({ type: 'event', time: new Date(), text: 'FIRST WINDOW LINE' }); saveState(); });

    const second = await first.context().newPage();
    await second.goto(base + (process.env.APP_FILE || 'post_monitor.html'));
    await ready(second);
    let s = await standby(second);
    t.ok(s.flag && s.shown, 'a second window opened alongside it covers itself and stands by', JSON.stringify(s));

    // The second window cannot overwrite the shift.
    const kept = await second.evaluate(() => {
      log = [{ type: 'event', time: new Date(), text: 'STALE SECOND WINDOW' }];
      saveState();
      return localStorage.getItem('jail_timer_state_final');
    });
    t.ok(/FIRST WINDOW LINE/.test(kept) && !/STALE SECOND WINDOW/.test(kept), 'nothing the standby window does is saved');
    const silent = await second.evaluate(() => { deadline = Date.now() - 60000; isOnRound = false; tick(); return document.title; });
    t.ok(!/OVERDUE/.test(silent), 'and it sounds and flashes nothing', silent);

    // Taking over: the second window reloads as the post, the first stands by.
    await Promise.all([second.waitForNavigation(), second.click('#standbyTakeBtn')]);
    await ready(second);
    s = await standby(second);
    t.ok(!s.flag && !s.shown, 'USE THIS WINDOW makes the second window the post', JSON.stringify(s));
    t.ok(await second.evaluate(() => log.some((e) => e.text === 'FIRST WINDOW LINE')), 'and it picks up everything the first window saved');
    await first.waitForFunction(() => standbyCopy === true, null, { timeout: 5000 }).catch(() => {});
    s = await standby(first);
    t.ok(s.flag && s.shown, 'the first window stands by the moment the post moves', JSON.stringify(s));

    // Closing the running window hands the post back to the one standing by.
    await second.close();
    await first.waitForNavigation({ timeout: 30000 }).catch(() => {});
    await ready(first);
    s = await standby(first);
    t.ok(!s.flag && !s.shown, 'when the running window is closed, the one standing by takes the post back by itself', JSON.stringify(s));

    t.ok(await first.evaluate(() => (document.documentElement.innerHTML.match(/getDocument\(\{[^}]*isEvalSupported: false/g) || []).length >= 3),
      'every PDF opened with pdf.js has isEvalSupported off');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
