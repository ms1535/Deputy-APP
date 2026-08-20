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

  // ---- It has to keep sounding, and not only on exact seconds -------------------------------
  // Reported after testing: "checked the app about the time it was supposed to alert and it was
  // flashing red with no alert." Flashing red means tick() was running and had reached the
  // overdue state, so the clock was fine -- only the sound was missing. Two reasons beyond the
  // suspended context, and both were written as though somebody were watching the screen:
  //
  //   if (remainingSeconds % 5 === 0 && remainingSeconds >= -30) playTone('overdue');
  //
  // The cutoff stopped the audible alarm thirty seconds after the round fell due. An alarm is
  // for fetching somebody who is NOT at the desk; giving up after half a minute gives up exactly
  // when it is needed. And the modulo only fired on exact seconds, so a tick skipped for any
  // reason took its beep with it.
  await withApp(base, { init: `(${FAKE_AUDIO.toString()})();` }, async (page, pageErrors) => {
    await useFake(page);

    const late = await page.evaluate(() => {
      resetAlarmCadence();
      const at = (secs) => { window.__audio.tones = 0; maybeAlarm('overdue', secs); return window.__audio.tones; };
      return {
        justDue: at(0),
        // Long past the old thirty-second cliff. Every one of these used to be silent.
        m2: (resetAlarmCadence(), at(-120)),
        m10: (resetAlarmCadence(), at(-600)),
        m30: (resetAlarmCadence(), at(-1800)),
      };
    });
    t.eq(late.justDue, 1, 'the alarm sounds when the round falls due');
    t.eq(late.m2, 1, 'and two minutes late');
    t.eq(late.m10, 1, 'and ten minutes late');
    t.eq(late.m30, 1, 'and half an hour late -- it does not give up on a deputy who is not back');

    // Not on the second, on the clock. A skipped tick delays a beep; it does not cancel it.
    const odd = await page.evaluate(() => {
      resetAlarmCadence();
      window.__audio.tones = 0;
      // Seconds that are not multiples of five -- the old gate would never have fired on these.
      [-7, -13, -21, -34].forEach(s => maybeAlarm('overdue', s));
      return window.__audio.tones;
    });
    t.eq(odd, 1, 'a second that is not a multiple of five still sounds');

    // But not once a second. It repeats at a cadence, and nothing about ticking faster changes it.
    const cadence = await page.evaluate(async () => {
      resetAlarmCadence();
      window.__audio.tones = 0;
      for (let i = 0; i < 40; i++) maybeAlarm('overdue', -i);   // forty ticks, no time passing
      return window.__audio.tones;
    });
    t.eq(cadence, 1, `forty ticks inside one gap sound once, not forty -- got ${cadence}`);

    // Crossing from "due soon" into "overdue" is news and sounds at once rather than waiting
    // out the remains of the warning gap.
    const crossed = await page.evaluate(() => {
      resetAlarmCadence();
      maybeAlarm('warning', 40);
      window.__audio.tones = 0;
      maybeAlarm('overdue', 0);
      return window.__audio.tones;
    });
    t.eq(crossed, 1, 'going overdue sounds immediately, not after the warning cadence runs out');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- A second way to the speaker -------------------------------------------------------------
  // WebAudio is a context the browser may suspend. One mechanism for the one alert this app
  // exists to give is a single point of failure, so there is an <audio> element behind it.
  await withApp(base, { init: `(${FAKE_AUDIO.toString()})();` }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      let played = 0;
      const el = ensureFallbackAudio();
      el.play = () => { played++; return Promise.resolve(); };
      alarmVolume = 1;
      // A context that cannot be brought back at all -- the state the browser leaves it in when
      // it refuses to resume without a gesture.
      audioCtx = { state: 'running', currentTime: 0,
                   createOscillator() { throw new Error('context is gone'); },
                   createGain() { return {}; }, destination: {} };
      playTone('overdue');
      await new Promise(r => setTimeout(r, 20));
      return { played, src: (el.src || '').slice(0, 22) };
    });
    t.eq(out.played, 1, 'a WebAudio failure falls through to the second path rather than going quiet');
    t.soft(/^data:audio\/wav;base64/.test(out.src),
      'and that path is a sound built into the page, not a file it has to fetch', out.src);

    // Muted is still muted, on either path.
    const muted = await page.evaluate(async () => {
      let played = 0;
      const el = ensureFallbackAudio();
      el.play = () => { played++; return Promise.resolve(); };
      alarmVolume = 0;
      audioCtx = null;
      playTone('overdue');
      await new Promise(r => setTimeout(r, 20));
      alarmVolume = 1;
      return played;
    });
    t.eq(muted, 0, 'the volume slider turns both of them off');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- A second clock, watching the first ----------------------------------------------------
  // A browser throttles timers in a background window. A worker's timer is not throttled the
  // same way, and its message arrives as an event rather than as a timer -- so it gets through
  // when a setInterval would not. It does not replace the ticker; it notices when the ticker has
  // stopped and drives one by hand.
  //
  // It has to be built from a Blob: a plain new Worker('worker.js') cannot load a sibling file
  // from a file:// page, and this app is opened by double-clicking it off a share. That the Blob
  // route works from file:// was measured on this browser before the code was written, and this
  // check keeps it measured.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const w = await page.evaluate(() => ({
        exists: !!tickWatchdog,
        isWorker: typeof Worker !== 'undefined' && tickWatchdog instanceof Worker,
      }));
      t.soft(w.exists && w.isWorker,
        'the watchdog is a real worker, started with the ticker', JSON.stringify(w));

      // It only steps in when the page's own clock has actually missed a beat. On a foreground
      // window it must cost nothing but a comparison.
      // An app with no shift on it has no ticker to watch, and must not be driven anyway.
      const idle = await page.evaluate(() => {
        let ticks = 0;
        const real = window.tick;
        tickHandle = null;
        lastTickMs = 0;                          // never ticked in its life
        window.tick = () => { ticks++; };
        tickWatchdog.onmessage({ data: 1 });
        window.tick = real;
        return ticks;
      });
      t.eq(idle, 0, 'an app with no timer running is not driven by the watchdog');

      const quiet = await page.evaluate(async () => {
        let ticks = 0;
        const real = window.tick;
        tickHandle = setInterval(() => {}, 60000);
        lastTickMs = Date.now();                 // the ticker is keeping up
        window.tick = () => { ticks++; };
        tickWatchdog.onmessage({ data: 1 });
        window.tick = real;
        return ticks;
      });
      t.eq(quiet, 0, 'a ticker that is keeping up is left alone');

      const stepped = await page.evaluate(async () => {
        let ticks = 0;
        const real = window.tick;
        lastTickMs = Date.now() - 60000;         // a minute -- throttled away
        window.tick = () => { ticks++; };
        tickWatchdog.onmessage({ data: 1 });
        window.tick = real;
        return ticks;
      });
      t.eq(stepped, 1, 'a ticker that has stopped gets driven by hand');

      // And a browser that will not give us a worker leaves the app exactly where it was.
      const survives = await page.evaluate(() => {
        const RealWorker = window.Worker;
        window.Worker = function () { throw new Error('blocked'); };
        tickWatchdog = null;
        let threw = false;
        try { startTickWatchdog(); } catch (e) { threw = true; }
        window.Worker = RealWorker;
        return { threw, watchdog: tickWatchdog };
      });
      t.soft(!survives.threw && survives.watchdog === null,
        'a browser that refuses one is handled, not crashed into',
        JSON.stringify(survives));

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- The channel that leaves the browser ----------------------------------------------------
  // A Windows notification is drawn by the OS, so it lands on top of whatever the deputy is
  // actually looking at -- which is the entire problem. Offline: the page hands a string to the
  // OS, no network anywhere in it.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await page.evaluate(() => {
        const made = [];
        window.Notification = function (title, opts) {
          made.push({ title, body: opts.body, tag: opts.tag, sticky: opts.requireInteraction });
        };
        window.Notification.permission = 'granted';
        storageSet('jail_notify_overdue', 'on');    // the deputy turned the switch on
        document.getElementById('postInput').value = 'E5';
        resetAlarmCadence();
        notifyOverdue(0);
        notifyOverdue(1);          // a second later -- must not stack
        return made;
      });
      t.eq(out.length, 1, `one notification, not one per beep -- got ${out.length}`);
      t.soft(/E5/.test(out[0].title) && /overdue/i.test(out[0].title),
        'it names the unit and what is wrong, since it appears away from the app', out[0].title);
      t.soft(/due now/.test(out[0].body), 'and how late it is', out[0].body);
      t.soft(out[0].sticky,
        'it stays up rather than fading after a few seconds -- the deputy is not at the desk');
      t.soft(!!out[0].tag,
        'and it is tagged, so a later one replaces it instead of piling up', out[0].tag);

      // Never without permission, and never a permission box on load.
      const denied = await page.evaluate(() => {
        const made = [];
        window.Notification = function () { made.push(1); };
        window.Notification.permission = 'denied';
        storageSet('jail_notify_overdue', 'on');    // switched on, but the browser says no
        resetAlarmCadence();
        notifyOverdue(5);
        return made.length;
      });
      t.eq(denied, 0, 'nothing is sent when the deputy has said no');

      const missing = await page.evaluate(() => {
        const real = window.Notification;
        delete window.Notification;
        let threw = false;
        try { notifyOverdue(5); } catch (e) { threw = true; }
        window.Notification = real;
        return threw;
      });
      t.soft(!missing, 'a browser without notifications is not an error, just one less channel');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- Nothing is sprung on the first click ---------------------------------------------------
  // "You get overwhelmed with popups now when you first open the app."
  //
  // The notification permission was asked for on the first click anywhere -- the same click that
  // asks for the unit folder back. Two browser permission boxes at once, and the one that
  // matters was underneath. A permission nobody asked for, arriving on top of one they have to
  // read, gets both dismissed on reflex -- and a dismissed permission is denied for good, which
  // is worse than never having asked.
  //
  // The folder is the one thing the first click is for. Everything else waits to be asked for.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await page.evaluate(async () => {
        let asked = 0;
        window.Notification = function () {};
        window.Notification.permission = 'default';
        window.Notification.requestPermission = () => { asked++; return Promise.resolve('granted'); };
        document.body.click();
        await new Promise((r) => setTimeout(r, 100));
        return { asked, enabled: notifyEnabled() };
      });
      t.eq(out.asked, 0, 'opening the app and clicking asks for no notification permission');
      t.soft(!out.enabled, 'and nothing is sent, because nobody has turned it on');

      // Turning the switch on is what asks -- a permission the deputy went looking for.
      const turned = await page.evaluate(async () => {
        let asked = 0;
        window.Notification = function () {};
        window.Notification.permission = 'default';
        window.Notification.requestPermission = () => {
          asked++; window.Notification.permission = 'granted'; return Promise.resolve('granted');
        };
        await toggleOverdueNotifications(true);
        return { asked, enabled: notifyEnabled(),
                 hint: document.getElementById('notifyHint').textContent,
                 box: document.getElementById('notifyToggle').checked };
      });
      t.eq(turned.asked, 1, 'the switch is what asks for it');
      t.soft(turned.enabled, 'and it is on afterwards');
      t.soft(/pop up over whatever you are working in/.test(turned.hint),
        'with the switch saying what it does', turned.hint);

      // Refused: the switch goes back rather than sitting on and doing nothing.
      const refused = await page.evaluate(async () => {
        window.Notification.permission = 'default';
        window.Notification.requestPermission = () => Promise.resolve('denied');
        document.getElementById('notifyToggle').checked = true;
        await toggleOverdueNotifications(true);
        return { enabled: notifyEnabled(), box: document.getElementById('notifyToggle').checked,
                 hint: document.getElementById('notifyHint').textContent };
      });
      t.soft(!refused.enabled && !refused.box,
        'a refused permission puts the switch back rather than leaving it on and silent',
        JSON.stringify(refused));
      // It used to say the fix was in site settings. It cannot promise that: this app is opened
      // straight from a file, and a page opened that way may not be allowed notifications at
      // all whatever is set. Sending a deputy hunting through browser settings and telling them
      // it will work afterwards is a promise this code has no way to keep -- so it says what it
      // knows, and names the channel that does still reach them.
      t.soft(/will not allow Windows alerts/.test(refused.hint),
        'and says the browser is refusing rather than blaming the deputy', refused.hint);
      t.soft(/taskbar/.test(refused.hint),
        'and points at what still works instead of promising a fix it cannot deliver',
        refused.hint);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Genuinely blocked by the browser: the switch tells the truth on the next open.
  //
  // What it must NOT do is write that back over the setting. It used to, and because a file://
  // page loses the grant every time the app is closed, that wiped the deputy's own choice on
  // every reopen -- and then the shift-start box came up unticked, reading 'off' as a decision
  // they never made. The display is the browser's business; the setting is theirs.
  await withApp(base, { init: `localStorage.setItem('jail_notify_overdue','on');` }, async (page) => {
    const out = await page.evaluate(() => {
      window.Notification = function () {};
      window.Notification.permission = 'denied';
      loadNotifySetting();
      return { box: document.getElementById('notifyToggle').checked,
               hint: document.getElementById('notifyHint').textContent,
               enabled: notifyEnabled(),
               stored: localStorage.getItem('jail_notify_overdue'),
               wanted: notifyWanted() };
    });
    t.soft(!out.box && !out.enabled,
      'a blocked permission stops the switch claiming to cover them', JSON.stringify(out));
    t.eq(out.stored, 'on',
      'but the setting itself is kept -- fixing it in site settings brings the alert back '
      + 'without anybody having to remember to switch it on again');
    t.soft(out.wanted, 'and the app still knows it was asked for', JSON.stringify(out));
    t.soft(/will not allow Windows alerts/.test(out.hint),
      'and says why, rather than looking on and doing nothing', out.hint);
    t.soft(/taskbar/.test(out.hint),
      'naming the channel that still reaches them with the app behind other windows', out.hint);
  });

  // And with the switch off, an overdue round sends nothing however late it gets.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const sent = await page.evaluate(() => {
      let made = 0;
      window.Notification = function () { made++; };
      window.Notification.permission = 'granted';    // permission there, switch off
      storageSet('jail_notify_overdue', 'off');
      resetAlarmCadence();
      notifyOverdue(45);
      return made;
    });
    t.eq(sent, 0, 'permission on its own is not consent -- the switch decides');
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

  // Every title write repaints the taskbar, so a state that is merely true does not write one
  // per second. OVERDUE is the deliberate exception -- that write IS the blink, and a round
  // nobody has walked is the one state worth spending a repaint a second on. Everything else
  // is written once, when it changes, and then left alone.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const counted = await page.evaluate(async () => {
      const count = (fn) => {
        let n = 0;
        const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
        Object.defineProperty(document, 'title', {
          configurable: true,
          get() { return desc.get.call(document); },
          set(v) { n++; desc.set.call(document, v); },
        });
        fn();
        Object.defineProperty(document, 'title', desc);
        return n;
      };
      isOnRound = false;
      deadline = Date.now() - 5 * 60000;
      document.getElementById('shiftEndInput').value = '';
      tick();                                        // settles on OVERDUE
      const overdue = count(() => { for (let i = 0; i < 20; i++) tick(); });

      // A round that is merely coming up: written once, then quiet.
      deadline = Date.now() + 60 * 1000;
      document.getElementById('warningSelect').value = '5';
      tick();
      const soon = count(() => { for (let i = 0; i < 20; i++) tick(); });
      return { overdue, soon };
    });
    t.eq(counted.overdue, 20,
      `an overdue round writes the title on every tick, because that write is the blink -- got ${counted.overdue}`);
    t.eq(counted.soon, 0,
      `while a round merely coming due writes it once and leaves it -- got ${counted.soon} in 20 ticks`);
  });

  // ---- The taskbar button --------------------------------------------------------------------
  // "Can the app have the ability to make the entire task bar flash?"
  //
  // Not the button itself: no web page can ask Windows to flash a taskbar button, and the only
  // thing that comes near it is asking to be brought to the front -- which would pull the deputy
  // out of whatever they were typing in, usually eDocs or a report. Wrong trade.
  //
  // The text ON the button is the page's though, and text that changes is movement. A static
  // "ROUND OVERDUE" is easy to look past; a marker alternating once a second is something the
  // eye catches, and it shows in Alt-Tab too.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const seen = await page.evaluate(() => {
      const titles = [];
      for (let i = 0; i < 4; i++) { setTitleState('OVERDUE'); titles.push(document.title); }
      setTitleState('');
      const cleared = document.title;
      setTitleState('due soon');
      const soon = document.title;
      const soonAgain = (() => { setTitleState('due soon'); return document.title; })();
      return { titles, cleared, soon, soonAgain, base: BASE_TITLE };
    });

    t.soft(seen.titles.every((x) => /ROUND OVERDUE/.test(x)),
      'the taskbar button says what is wrong the whole time it is wrong',
      JSON.stringify(seen.titles));
    t.soft(seen.titles[0] !== seen.titles[1] && seen.titles[1] !== seen.titles[2],
      'and it changes every second, because movement is what the eye catches on a taskbar',
      JSON.stringify(seen.titles));
    t.soft(seen.titles[0] === seen.titles[2] && seen.titles[1] === seen.titles[3],
      'alternating between two, not scrolling through many', JSON.stringify(seen.titles));
    t.soft(seen.titles.every((x) => x.indexOf(seen.base) !== -1),
      'with the app still named, so the button is still identifiable',
      JSON.stringify(seen.titles));

    t.eq(seen.cleared, seen.base, 'a round no longer overdue puts the title back');
    t.soft(/Round due/.test(seen.soon), 'the warning state has its own title', seen.soon);
    t.eq(seen.soon, seen.soonAgain,
      'and does NOT blink -- every title write repaints the taskbar, so only the state worth '
      + 'interrupting somebody for is allowed to do it once a second');
  });

  // ---- Asking for the permission is not something to do on a loop ------------------------------
  // The re-arm added when reopening stopped erasing the setting asked on the first click of
  // every app open. That looks helpful and is how an origin gets blocked for good: Chrome counts
  // dismissals, so a prompt that reappears two or three times a day is a machine for burning the
  // permission it is trying to restore. It gets one go, ever.
  await withApp(base, {
    init: `localStorage.setItem('jail_notify_overdue','on');
           window.__asked = 0;
           window.Notification = function () {};
           window.Notification.permission = 'default';
           window.Notification.requestPermission = async () => { window.__asked++; return 'default'; };`,
  }, async (page) => {
    const first = await page.evaluate(async () => {
      handoffNeedsReallow = false;
      document.body.click();
      await new Promise((r) => setTimeout(r, 30));
      return { asked: window.__asked, flag: localStorage.getItem('jail_notify_auto_asked') };
    });
    t.eq(first.asked, 1, 'it asks once');
    t.eq(first.flag, 'yes', 'and remembers that it has');

    // A second open: dismissed once already, so it does not ask again on its own.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof armNotifyRegrant === 'function');
    const second = await page.evaluate(async () => {
      window.__asked = 0;
      window.Notification.permission = 'default';
      window.Notification.requestPermission = async () => { window.__asked++; return 'default'; };
      handoffNeedsReallow = false;
      document.body.click();
      await new Promise((r) => setTimeout(r, 30));
      return window.__asked;
    });
    t.eq(second, 0,
      'and never again on its own -- repeated dismissals are what get an origin blocked');

    // A deliberate press is the deputy saying "ask me", and clears the guard.
    const deliberate = await page.evaluate(async () => {
      window.__asked = 0;
      window.Notification.requestPermission = async () => { window.__asked++; return 'granted'; };
      await toggleOverdueNotifications(true);
      return { asked: window.__asked, flag: localStorage.getItem('jail_notify_auto_asked') };
    });
    t.eq(deliberate.asked, 1, 'pressing the switch still asks');
    t.soft(!deliberate.flag, 'and lets the app try again on its own next time',
      String(deliberate.flag));
  });
};
