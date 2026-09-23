'use strict';
// Two ways the overdue alarm went completely quiet, both found by a code review and both
// measured in a browser before they were fixed.
//
// 1. The clock ran last in the once-a-second tick, after a dozen panel renders, with nothing
//    between them. A requests list saved with one empty entry in it -- `[null]` -- threw in the
//    first of those renders, every second, so the countdown was never reached. A round five
//    seconds overdue read TIMER PENDING: no tone, no flash, nothing on the taskbar.
//
// 2. When the browser had put WebAudio to sleep and would not wake it, playTone waited on
//    resume(), was refused, and did nothing. The <audio> fallback that exists for exactly
//    that case was only reachable from inside emitTone, which a refused resume never got to.
//    Six and a half seconds overdue: zero tones of either kind.

const { withApp } = require('../lib');

// A round five seconds overdue, mid-shift, with the ticker running. Returns what the deputy
// would see after a couple of seconds of it.
const OVERDUE = `(async () => {
  document.getElementById('shiftStartInput').value = '07:00';
  const e = new Date(Date.now() + 6 * 3600000);
  document.getElementById('shiftEndInput').value =
    String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
  lastRoundCompleteTime = new Date(Date.now() - 3600000);
  deadline = Date.now() - 5000;
  isOnRound = false;
  heldOverShiftMs = null;
  let threw = '';
  try { startTicker(); } catch (err) { threw = err.message; }
  await new Promise(r => setTimeout(r, 2200));
  return { threw, status: statusLabel.textContent, clock: clockDisplay.className, title: document.title };
})()`;

const isOverdue = (r) => r.status === 'MANDATORY CHECK OVERDUE' && /\bover\b/.test(r.clock)
  && /ROUND OVERDUE/.test(r.title);

// Wrong shapes for the lists that were still loaded with `JSON.parse(saved) || []`.
const DAMAGED = `
  localStorage.setItem('jail_asks', '[null]');
  localStorage.setItem('jail_active_sharps', '{"0":{"item":"RAZOR"}}');
  localStorage.setItem('jail_viapath', '[null, 7]');
  localStorage.setItem('jail_archibus', '"not a list"');
  localStorage.setItem('jail_diets', '{"x":1}');
  localStorage.setItem('jail_lockdowns', '{"1A":null}');
  localStorage.setItem('jail_rec_loss', '{"1A":5}');
`;

exports.name = 'nothing else on the page can silence the overdue alarm';

exports.run = async (base, t) => {
  // ---- 1a. Damaged saved lists ---------------------------------------------------------------
  // The exact case that was measured: one empty entry in the requests list, nothing else.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');
                               localStorage.setItem('jail_asks', '[null]');` },
    async (page) => {
      const r = await page.evaluate(OVERDUE);
      t.ok(isOverdue(r), 'one empty entry in the requests list: the round still reads OVERDUE',
        JSON.stringify(r));
    });

  // And every list that was loaded the unsafe way, damaged at once.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` + DAMAGED },
    async (page, pageErrors) => {
      const r = await page.evaluate(OVERDUE);
      t.eq(r.threw, '', 'the first tick does not throw on damaged saved lists');
      t.ok(isOverdue(r), 'a round five seconds overdue still reads OVERDUE on screen and taskbar',
        JSON.stringify(r));
      const shapes = await page.evaluate(() => ({
        asks: Array.isArray(asks) && asks.length, sharps: Array.isArray(activeSharps) && activeSharps.length,
        viapath: Array.isArray(viapathIssues) && viapathIssues.length,
        archibus: Array.isArray(archibusJobs) && archibusJobs.length,
        diets: Array.isArray(diets), lockdowns: Object.keys(lockdowns).length,
        recLoss: Object.keys(recLoss).length,
      }));
      t.eq(JSON.stringify(shapes), JSON.stringify({ asks: 0, sharps: 0, viapath: 0, archibus: 0,
        diets: true, lockdowns: 0, recLoss: 0 }), 'each damaged list comes back as an empty one of the right shape');
      // The pass-on and the relief check walk these lists too.
      const carried = await page.evaluate(() => { try { carryingList(); return 'ok'; } catch (e) { return e.message; } });
      t.eq(carried, 'ok', 'the handover list can still be built');
      t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
    });

  // ---- 1b. A panel that throws, whatever the reason ------------------------------------------
  // The loaders are one way in. The tick is the thing that has to hold, so break its panels
  // directly and check the clock does not care.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page) => {
      const r = await page.evaluate(`(async () => {
        const boom = () => { throw new Error('panel broke'); };
        renderPostStrip = boom; renderAsks = boom; renderAppointments = boom;
        checkAppointments = boom; updateHeldNote = boom; updateShiftEndAlert = boom;
        appointmentTitleState = boom; shiftStartupStage = boom;
        return ${OVERDUE};
      })()`);
      t.eq(r.threw, '', 'the tick does not throw when its panels do');
      t.ok(isOverdue(r), 'the overdue alarm still shows with every other panel broken', JSON.stringify(r));
    });

  // ---- 2. Sound when WebAudio will not wake --------------------------------------------------
  const refuse = `
    window.__fallback = 0; window.__osc = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (this.volume > 0) window.__fallback++; return play.apply(this, arguments); };
    const C = window.AudioContext;
    Object.defineProperty(C.prototype, 'state', { get() { return 'suspended'; } });
    C.prototype.resume = function () { return __RESUME__; };
    const osc = C.prototype.createOscillator;
    C.prototype.createOscillator = function () { window.__osc++; return osc.apply(this, arguments); };
  `;
  for (const [how, resume] of [['refused', `Promise.reject(new Error('blocked'))`],
                               ['never answered', `new Promise(() => {})`]]) {
    await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');`
                               + refuse.replace('__RESUME__', resume) },
      async (page) => {
        await page.evaluate(`initAudio(); ${OVERDUE}`);
        await page.waitForTimeout(4000);
        const n = await page.evaluate(() => ({ fallback: window.__fallback, osc: window.__osc }));
        t.ok(n.fallback >= 1, `WebAudio asleep and resume ${how}: the backup beep sounds`, JSON.stringify(n));
      });
  }
};
