'use strict';
// "What about an away from desk button, because sometimes if we get up for something we aren't
//  doing an entire round so I don't want to hit the round button." -- and those were the times
// the body camera stayed on the desk.
//
// AWAY FROM DESK gives the same body camera check a round does (full screen, spoken, per the
// setting) and marks the post away. It does not start a round, move the timer, silence the
// alarm, or write to the shift log. BACK AT DESK clears it; starting a round clears it too.

const { withApp } = require('../lib');

const FAKE_SPEECH = `
  window.__said = [];
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => [{ name: 'Microsoft Zira', lang: 'en-US', localService: true }],
    speak: (u) => { window.__said.push(u.text); setTimeout(() => u.onstart && u.onstart(), 5); setTimeout(() => u.onend && u.onend(), 30); },
    cancel: () => {}, addEventListener: () => {} }});
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  localStorage.setItem('jail_inventory_done','skip');`;

const view = (page) => page.evaluate(() => ({
  stop: document.getElementById('bodyCamStop').classList.contains('open'),
  sub: document.getElementById('bodyCamStopSub').textContent,
  btn: document.getElementById('awayBtn').textContent.replace(/\s+/g, ' ').trim(),
  onRound: isOnRound, deadline, said: window.__said.slice(),
}));

exports.name = 'away from the desk, not on a round';

exports.run = async (base, t) => {
  await withApp(base, { init: FAKE_SPEECH }, async (page, pageErrors) => {
    await page.evaluate(() => {
      lastRoundCompleteTime = new Date(Date.now() - 10 * 60000);
      deadline = Date.now() + 40 * 60000; saveState();
    });
    const before = await page.evaluate(() => ({ deadline, log: log.length }));

    await page.click('#awayBtn');
    let v = await view(page);
    t.ok(v.stop && /not a round/.test(v.sub), 'AWAY FROM DESK brings up the body camera check, saying it is not a round', v.sub);
    t.ok(v.said.some((x) => /Body camera/.test(x)), 'and says "Body camera" out loud', JSON.stringify(v.said));
    t.ok(!v.onRound && v.deadline === before.deadline, 'no round is started and the timer does not move');
    await page.click('#bodyCamStopBtn');
    v = await view(page);
    t.ok(!v.stop && /Back At Desk \(away since \d\d:\d\d\)/i.test(v.btn), 'answered, the button reads BACK AT DESK with the time', v.btn);
    t.eq(await page.evaluate((n) => log.length === n, before.log), true, 'nothing goes in the shift log');

    // Still away after a reload.
    await page.reload();
    await page.waitForFunction(() => typeof window.toggleAccordion === 'function');
    t.ok(/Back At Desk/i.test((await view(page)).btn), 'still marked away after the app is reloaded');

    // The alarm still sounds while away.
    const alarm = await page.evaluate(() => { deadline = Date.now() - 5000; tick(); return statusLabel.textContent; });
    t.eq(alarm, 'MANDATORY CHECK OVERDUE', 'a round falling due while away still raises the alarm');

    // Back at desk.
    await page.click('#awayBtn');
    t.ok(/Away From Desk/i.test((await view(page)).btn), 'BACK AT DESK puts it back');

    // Away, then a round started: the round takes over.
    await page.click('#awayBtn');
    await page.click('#bodyCamStopBtn');
    await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));
    v = await view(page);
    t.ok(v.onRound && /Away From Desk/i.test(v.btn) && v.stop && /round started/.test(v.sub),
      'starting a round clears "away" and asks about the camera for the round', JSON.stringify({ btn: v.btn, sub: v.sub }));
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
