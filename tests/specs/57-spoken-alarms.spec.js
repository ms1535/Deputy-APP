'use strict';
// "I'd like to make the early warning alert say the time instead of a sound alert, also I'd like
//  to test switching the round alert to a vocal alarm."
//
// The warning speaks by default: how long is left and the clock time it is due. The overdue
// alarm keeps the beep by default, with Voice and Voice-and-beep to try, and HEAR IT buttons in
// Post Settings for both. Spoken only with a voice that lives on this computer.
//
// A spoken alarm is still an alarm, so it is never allowed to be the thing that goes quiet: no
// voice, an error, or speech that has not started within a second and a half all sound the
// beep instead. And with no voice on the computer at all, a voice setting runs the old beep at
// the old five-second pace.

const { withApp } = require('../lib');

// `how`: 'works' (starts and finishes), 'hangs' (accepted, never starts), 'dies' (starts, then
// reports an error part way through), 'stalls' (starts, never finishes), 'none' (no local voice).
const FAKE_SPEECH = (how) => `
  window.__said = []; window.__cancels = 0;
  const voices = [{ name: 'Google US English', lang: 'en-US', localService: false }];
  if (${JSON.stringify(how)} !== 'none') voices.push({ name: 'Microsoft Zira', lang: 'en-US', localService: true });
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices,
    speak: (u) => {
      window.__said.push({ text: u.text, voice: u.voice && u.voice.name });
      const how = ${JSON.stringify(how)};
      window.__current = u;
      if (how === 'works' || how === 'dies' || how === 'stalls') setTimeout(() => u.onstart && u.onstart(), 10);
      if (how === 'works') setTimeout(() => { if (window.__current === u && u.onend) u.onend(); }, 60);
      if (how === 'dies') setTimeout(() => u.onerror && u.onerror({ error: 'synthesis-failed' }), 60);
    },
    // A real engine reports a cut-off line as 'interrupted' -- which is what the app has to tell
    // apart from a real failure.
    cancel: () => {
      window.__cancels++;
      const u = window.__current; window.__current = null;
      if (u && u.onerror) setTimeout(() => u.onerror({ error: 'interrupted' }), 0);
    },
    addEventListener: () => {},
  }});
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  localStorage.setItem('jail_inventory_done', 'skip');
  localStorage.setItem('jail_bodycam_reminder', 'off');
`;

// Tones are counted at playTone, which is where every beep -- and every fallback -- goes.
const SETUP = () => {
  window.__tones = [];
  playTone = (k) => window.__tones.push(k);
  document.getElementById('shiftStartInput').value = '07:00';
  const e = new Date(Date.now() + 6 * 3600000);
  document.getElementById('shiftEndInput').value =
    String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
  lastRoundCompleteTime = new Date(Date.now() - 3600000);
  isOnRound = false; heldOverShiftMs = null;
  warningSelect.value = '5';
};
const reset = () => { window.__said = []; window.__tones = []; resetAlarmCadence(); };
const heard = (page) => page.evaluate(() => ({ said: window.__said.map((s) => s.text), voice: (window.__said[0] || {}).voice, tones: window.__tones.slice() }));
const setSel = (id, v) => `(() => { const s = document.getElementById('${id}'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`;

exports.name = 'the spoken warning and the voice overdue alarm';

exports.run = async (base, t) => {
  // ---- The warning says the time ---------------------------------------------------------------
  await withApp(base, { init: FAKE_SPEECH('works') }, async (page, pageErrors) => {
    await page.evaluate(SETUP);
    t.eq(await page.evaluate(() => document.getElementById('warningSoundSelect').value), 'voice',
      'the early warning is spoken by default');
    t.eq(await page.evaluate(() => document.getElementById('overdueSoundSelect').value), 'beep',
      'the overdue alarm is still the beep by default');

    const due = await page.evaluate(() => { deadline = Date.now() + 150000; tick(); return sayClock(deadline); });
    let h = await heard(page);
    t.ok(h.said.length === 1 && h.said[0] === 'Security round due in 3 minutes.',
      'the warning says how long is left -- minutes only, the clock time was too much once a minute', JSON.stringify(h.said));
    t.eq(h.voice, 'Microsoft Zira', 'with the voice on this computer, never the network one');
    await page.waitForTimeout(1700);
    t.eq((await heard(page)).tones.length, 0, 'and no beep with it -- the voice replaces the sound');

    // Warning set back to beep.
    await page.evaluate(reset);
    await page.evaluate(setSel('warningSoundSelect', 'beep'));
    await page.evaluate(() => { deadline = Date.now() + 150000; tick(); });
    h = await heard(page);
    t.ok(h.said.length === 0 && h.tones.join() === 'warning', 'set to Beep, the warning beeps as it used to', JSON.stringify(h));

    // ---- Overdue: beep by default, unchanged -------------------------------------------------
    await page.evaluate(reset);
    await page.evaluate(() => { deadline = Date.now() - 5000; tick(); });
    h = await heard(page);
    t.ok(h.said.length === 0 && h.tones.join() === 'overdue', 'overdue on the default: the beep, no voice', JSON.stringify(h));

    // ---- Overdue: voice --------------------------------------------------------------------
    await page.evaluate(reset);
    await page.evaluate(setSel('overdueSoundSelect', 'voice'));
    // A fixed clock, so the cadence can be walked second by second.
    const walk = (secsOverdue, steps) => page.evaluate(({ secsOverdue, steps }) => {
      const real = Date.now; let now = real();
      Date.now = () => now;
      const out = [];
      for (const s of steps) {
        now += s * 1000;
        maybeAlarm('overdue', -(secsOverdue + Math.round((now - real()) / 1000)));
        out.push({ said: window.__said.length, tones: window.__tones.length });
      }
      Date.now = real;
      return out;
    }, { secsOverdue, steps });
    let w = await walk(185, [0, 5, 5, 5]);
    h = await heard(page);
    t.ok(/^Security round overdue\. 3 minutes\.$/.test(h.said[0] || ''), 'voice: it says how long the round is overdue', JSON.stringify(h.said));
    t.eq(JSON.stringify(w.map((x) => x.said)), JSON.stringify([1, 1, 2, 2]), 'voice: every ten seconds, not every five');
    await page.waitForTimeout(1700);
    t.eq((await heard(page)).tones.length, 0, 'voice: no beep while the voice is working');

    // ---- Overdue: voice and beep -----------------------------------------------------------
    await page.evaluate(reset);
    await page.evaluate(setSel('overdueSoundSelect', 'both'));
    w = await walk(10, [0, 5, 5, 5, 5, 5, 5]);
    t.eq(JSON.stringify(w.map((x) => x.tones)), JSON.stringify([1, 2, 3, 4, 5, 6, 7]), 'voice and beep: the beep keeps its five-second pace');
    t.eq(JSON.stringify(w.map((x) => x.said)), JSON.stringify([1, 1, 1, 1, 1, 1, 2]), 'voice and beep: the voice every thirty seconds');

    // ---- Getting up stops the talking --------------------------------------------------------
    const before = await page.evaluate(() => window.__cancels);
    await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));
    t.ok(await page.evaluate((b) => window.__cancels > b, before), 'getting up cuts the spoken alarm off');
    await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));

    // ---- Hear it -----------------------------------------------------------------------------
    await page.evaluate(reset);
    await page.evaluate(setSel('warningSoundSelect', 'voice'));
    await page.evaluate(setSel('overdueSoundSelect', 'voice'));
    await page.evaluate(() => { testWarningSound(); });
    h = await heard(page);
    t.ok(/^Security round due in 4 minutes\.$/.test(h.said[0] || ''), 'HEAR IT plays the warning as it will sound', JSON.stringify(h.said));
    await page.evaluate(() => { window.__said = []; testOverdueSound(); });
    await page.waitForTimeout(50);
    h = await heard(page);
    t.ok(/overdue/.test(h.said[0] || ''), 'HEAR IT plays the overdue voice', JSON.stringify(h.said));
    t.ok(/Microsoft Zira/.test(await page.evaluate(() => document.getElementById('voiceStatus').textContent)),
      'Post Settings names the voice it will use');

    // ---- Remembered --------------------------------------------------------------------------
    t.eq(await page.evaluate(() => [localStorage.getItem('jail_warning_sound'), localStorage.getItem('jail_overdue_sound')].join()),
      'voice,voice', 'both settings are saved');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });

  // ---- Speech accepted but never starts: the beep goes instead ---------------------------------
  await withApp(base, { init: FAKE_SPEECH('hangs') + `localStorage.setItem('jail_overdue_sound','voice');` },
    async (page) => {
      await page.evaluate(SETUP);
      await page.evaluate(() => { deadline = Date.now() + 150000; tick(); });
      await page.evaluate(() => { deadline = Date.now() - 5000; window.__tones = []; tick(); });
      t.eq((await heard(page)).tones.length, 0, 'hung speech: nothing yet, it is given a moment to start');
      await page.waitForTimeout(1800);
      t.ok((await heard(page)).tones.indexOf('overdue') !== -1, 'hung speech: after a second and a half the overdue beep sounds instead');
    });

  // ---- Speech that starts and then fails, or never finishes: the beep goes instead -------------
  for (const [how, wait, label] of [['dies', 300, 'an error after the speech has started'],
                                     ['stalls', 8600, 'speech that started and never finished']]) {
    await withApp(base, { init: FAKE_SPEECH(how) + `localStorage.setItem('jail_overdue_sound','voice');` },
      async (page) => {
        await page.evaluate(SETUP);
        await page.evaluate(() => { deadline = Date.now() - 5000; window.__tones = []; tick(); });
        await page.waitForTimeout(wait);
        t.ok((await heard(page)).tones.indexOf('overdue') !== -1, `${label}: the overdue beep sounds instead`);
      });
  }

  // ---- The app's own cut-off is not a failure ---------------------------------------------------
  await withApp(base, { init: FAKE_SPEECH('stalls') + `localStorage.setItem('jail_overdue_sound','voice');` },
    async (page) => {
      await page.evaluate(SETUP);
      await page.evaluate(() => { deadline = Date.now() - 5000; tick(); });
      await page.waitForTimeout(100);
      await page.evaluate(() => { window.__tones = []; toggleRound({ skipInventoryPrompt: true }); });
      await page.waitForTimeout(8600);
      t.eq((await heard(page)).tones.length, 0, 'getting up cuts the voice off, and that is not treated as a failure');
    });

  // ---- No voice on this computer ---------------------------------------------------------------
  await withApp(base, { init: FAKE_SPEECH('none') + `localStorage.setItem('jail_overdue_sound','voice');` },
    async (page) => {
      await page.evaluate(SETUP);
      await page.evaluate(() => { deadline = Date.now() + 150000; tick(); });
      let h = await heard(page);
      t.ok(h.said.length === 0 && h.tones.join() === 'warning', 'no voice: the warning beeps, and nothing goes to a network voice', JSON.stringify(h));
      await page.evaluate(() => { window.__tones = []; });
      const w = await page.evaluate(() => {
        const real = Date.now; let now = real(); Date.now = () => now;
        const out = [];
        for (let i = 0; i < 4; i++) { maybeAlarm('overdue', -(10 + i * 5)); out.push(window.__tones.length); now += 5000; }
        Date.now = real;
        return out;
      });
      t.eq(JSON.stringify(w), JSON.stringify([1, 2, 3, 4]), 'no voice: the voice setting runs the old beep, every five seconds');
      t.ok(/No voice found/.test(await page.evaluate(() => document.getElementById('voiceStatus').textContent)),
        'Post Settings says there is no voice, and that it will beep');
    });
};
