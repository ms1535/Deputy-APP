'use strict';
// "Sometimes when the post monitor isn't the active window it misses audible alerts of when a
//  round is due."
//
// It had a silent off-switch in it:
//
//   if (!audioCtx) initAudio();
//   if (!audioCtx || audioCtx.state !== 'running') return;
//
// A browser suspends an AudioContext when its window goes to the background. initAudio() is the
// only thing that resumes one, it only ran when audioCtx was null, and it was bound {once:true}
// on the first click of the day. So the first time a deputy put another window on top, the
// context suspended and every alarm after that returned without a sound -- for the rest of the
// shift, with nothing on screen saying so. A round alert that does not sound is the one failure
// this whole app exists to prevent.
//
// Two answers, because sound has more ways to fail than this one. Resume the context rather than
// dropping the tone; and put the state in the window title, which reaches the Windows taskbar
// and alt-tab whether or not the app is on top, cannot be suspended, and does not care what the
// volume slider or the system mixer are set to.

const { withApp } = require('../lib');

// A stand-in AudioContext that records what was asked of it, so the check is on what the app
// does about a suspended context rather than on whether a headless browser made a noise.
const FAKE_AUDIO = () => {
  window.__audio = { resumes: 0, tones: 0, state: 'running' };
  const node = () => ({ connect() {}, start() {}, stop() {},
    frequency: { setValueAtTime() {} }, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
    type: '' });
  window.__fakeCtx = {
    get state() { return window.__audio.state; },
    currentTime: 0,
    resume() {
      window.__audio.resumes++;
      window.__audio.state = 'running';
      return Promise.resolve();
    },
    createOscillator() { window.__audio.tones++; return node(); },
    createGain() { return node(); },
    destination: {},
  };
};

const useFake = (page) => page.evaluate(() => {
  audioCtx = window.__fakeCtx;
  alarmVolume = 1;
});

exports.name = 'the alarm when the window is not on top';

exports.run = async (base, t) => {
  // ---- A suspended context is resumed, not skipped ------------------------------------------
  await withApp(base, { init: `(${FAKE_AUDIO.toString()})();` }, async (page, pageErrors) => {
    await useFake(page);

    const out = await page.evaluate(async () => {
      window.__audio.state = 'suspended';        // the window went behind something
      playTone('overdue');
      await new Promise((r) => setTimeout(r, 30));   // resume() is a promise
      return { resumes: window.__audio.resumes, tones: window.__audio.tones,
               state: window.__audio.state };
    });

    t.eq(out.resumes, 1, 'a suspended context is resumed rather than silently returned from');
    t.eq(out.tones, 1, 'and the alarm actually sounds -- this is the whole bug');
    t.eq(out.state, 'running', 'leaving the context live for the next one');

    // And a running one is not resumed for no reason.
    const again = await page.evaluate(() => {
      const before = window.__audio.resumes;
      playTone('overdue');
      return { extraResumes: window.__audio.resumes - before, tones: window.__audio.tones };
    });
    t.eq(again.extraResumes, 0, 'a context already running is left alone');
    t.eq(again.tones, 2, 'and still sounds');

    // Muted is muted. Somebody who turned the volume down meant it.
    const muted = await page.evaluate(async () => {
      alarmVolume = 0;
      window.__audio.state = 'suspended';
      const before = window.__audio.tones;
      playTone('overdue');
      await new Promise((r) => setTimeout(r, 30));
      alarmVolume = 1;
      return window.__audio.tones - before;
    });
    t.eq(muted, 0, 'the volume slider still turns it off, resume or no resume');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // A browser that refuses to resume must not take the app down with it.
  await withApp(base, { init: `(${FAKE_AUDIO.toString()})();` }, async (page, pageErrors) => {
    await useFake(page);
    const out = await page.evaluate(async () => {
      window.__fakeCtx.resume = () => Promise.reject(new Error('not allowed'));
      window.__audio.state = 'suspended';
      playTone('overdue');
      await new Promise((r) => setTimeout(r, 30));
      return 'survived';
    });
    t.eq(out, 'survived', 'a refused resume is swallowed, not thrown into the shift');
    t.soft(pageErrors.length === 0, 'and nothing reaches the console', pageErrors[0]);
  });

  // ---- The title, which reaches the taskbar -------------------------------------------------
  // The channel that works when the app is behind another window, the volume is down, or the
  // machine is muted at the mixer.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const base0 = await page.title();
      t.soft(/Corrections Post Monitor/.test(base0), 'the ordinary title names the app', base0);

      const overdue = await page.evaluate(() => {
        isOnRound = false;
        lastRoundCompleteTime = new Date(Date.now() - 60 * 60000);
        deadline = Date.now() - 5 * 60000;          // five minutes late
        heldOverShiftMs = null;
        document.getElementById('shiftEndInput').value = '';
        tick();
        return document.title;
      });
      t.soft(/OVERDUE/.test(overdue),
        'an overdue round says so in the title, where the taskbar shows it', overdue);
      t.soft(/Corrections Post Monitor/.test(overdue),
        'without losing which app it is -- there may be three windows open', overdue);

      const soon = await page.evaluate(() => {
        deadline = Date.now() + 60000;              // inside the warning window
        tick();
        return document.title;
      });
      t.soft(/due/i.test(soon) && !/OVERDUE/.test(soon),
        'a round coming up reads differently from one already late', soon);

      const walking = await page.evaluate(() => {
        isOnRound = true; roundStartTime = new Date();
        tick();
        return document.title;
      });
      t.eq(walking, base0, 'and while the round is being walked the title goes quiet again');

      const back = await page.evaluate(() => {
        isOnRound = false;
        deadline = Date.now() + 40 * 60000;         // plenty of time
        tick();
        return document.title;
      });
      t.eq(back, base0, 'as it does with nothing owed');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // The title is written once per change, not once per second -- it repaints the taskbar.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const writes = await page.evaluate(async () => {
      isOnRound = false;
      deadline = Date.now() - 5 * 60000;
      document.getElementById('shiftEndInput').value = '';
      tick();                                        // settles on OVERDUE
      let n = 0;
      const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
      Object.defineProperty(document, 'title', {
        configurable: true,
        get() { return desc.get.call(document); },
        set(v) { n++; desc.set.call(document, v); },
      });
      for (let i = 0; i < 20; i++) tick();
      Object.defineProperty(document, 'title', desc);
      return n;
    });
    t.eq(writes, 0, `twenty ticks in the same state write the title ${writes} times, not 20`);
  });
};
