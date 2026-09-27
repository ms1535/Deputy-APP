'use strict';
// "Is there different voice options to use, or is the one the program use it?" -- then
// "yeah let me download some more".
//
// Post Settings > Voice lists every voice installed on this computer -- never an online one --
// with Automatic (the first US English voice, as before) at the top, and a speed: Slower,
// Normal, Faster, Fastest. Picking either plays it. The pick is kept on this PC only (another
// PC may not have that voice); if the voice goes away the app goes back to automatic.

const { withApp } = require('../lib');

const FAKE_SPEECH = `
  window.__said = [];
  window.__voices = [
    { name: 'Google US English', lang: 'en-US', localService: false },
    { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true },
    { name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB', localService: true },
  ];
  window.__onVoices = [];
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => window.__voices,
    speak: (u) => { window.__said.push({ text: u.text, voice: u.voice && u.voice.name, rate: u.rate });
                    setTimeout(() => u.onstart && u.onstart(), 5); setTimeout(() => u.onend && u.onend(), 20); },
    cancel: () => {},
    addEventListener: (ev, fn) => { if (ev === 'voiceschanged') window.__onVoices.push(fn); },
  }});
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  localStorage.setItem('jail_inventory_done', 'skip');
  localStorage.setItem('jail_bodycam_reminder', 'off');
`;

const pick = (id, v) => `(() => { const s = document.getElementById('${id}'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change')); })()`;

exports.name = 'choosing the voice and its speed';

exports.run = async (base, t) => {
  await withApp(base, { init: FAKE_SPEECH }, async (page, pageErrors) => {
    const opts = () => page.evaluate(() => [...document.getElementById('alarmVoiceSelect').options]
      .map((o) => ({ v: o.value, t: o.textContent, off: o.disabled })));

    let o = await opts();
    t.eq(o[0].v, '', 'the first choice is Automatic');
    t.ok(o.some((x) => /Zira/.test(x.t)) && o.some((x) => /Hazel/.test(x.t)),
      'every voice on this computer is listed, US or not', JSON.stringify(o));
    t.ok(!o.some((x) => /Google/.test(x.t)), 'an online voice is never offered');
    t.ok(o.every((x) => !/^Microsoft /.test(x.t)), 'names are shortened -- "Zira", not "Microsoft Zira"', JSON.stringify(o.map((x) => x.t)));

    // Automatic: the first US English voice, as before.
    let said = await page.evaluate(async () => { __said = []; speakAlarm('x', () => {}); await new Promise((r) => setTimeout(r, 50)); return __said; });
    t.ok(/David/.test(said[0] && said[0].voice) && said[0].rate === 1, 'automatic speaks with the first US voice at normal speed', JSON.stringify(said));

    // Pick Zira: it plays straight away, is kept, and the alarms use it.
    said = await page.evaluate(async (js) => { __said = []; eval(js); await new Promise((r) => setTimeout(r, 50)); return __said; },
      pick('alarmVoiceSelect', 'Microsoft Zira - English (United States)'));
    t.ok(said.length === 1 && /Zira/.test(said[0].voice) && /due in 4 minutes/.test(said[0].text),
      'picking a voice plays it', JSON.stringify(said));
    t.eq(await page.evaluate(() => localStorage.getItem('jail_alarm_voice')), 'Microsoft Zira - English (United States)', 'the pick is saved');
    said = await page.evaluate(async () => { __said = []; testOverdueSound(); await new Promise((r) => setTimeout(r, 50)); return __said; });

    // Speed.
    said = await page.evaluate(async (js) => { __said = []; eval(js); await new Promise((r) => setTimeout(r, 50)); return __said; },
      pick('voiceRateSelect', '1.15'));
    t.ok(said.length === 1 && said[0].rate === 1.15 && /Zira/.test(said[0].voice), 'Faster plays at 1.15, in the voice picked', JSON.stringify(said));
    t.eq(await page.evaluate(() => localStorage.getItem('jail_voice_rate')), '1.15', 'the speed is saved');

    // Reopened: both come back.
    await page.reload();
    await page.waitForFunction(() => typeof window.toggleAccordion === 'function');
    const back = await page.evaluate(() => ({ v: document.getElementById('alarmVoiceSelect').value,
      r: document.getElementById('voiceRateSelect').value, status: document.getElementById('voiceStatus').textContent }));
    t.ok(/Zira/.test(back.v) && back.r === '1.15' && /Zira/.test(back.status),
      'after a reload the voice and speed are still set, and Post Settings names the voice', JSON.stringify(back));

    // The picked voice is removed from the computer: back to automatic, and the list says so.
    const gone = await page.evaluate(async () => {
      window.__voices = window.__voices.filter((v) => !/Zira/.test(v.name));
      __onVoices.forEach((f) => f());
      __said = []; speakAlarm('x', () => {}); await new Promise((r) => setTimeout(r, 50));
      const sel = document.getElementById('alarmVoiceSelect');
      return { voice: __said[0] && __said[0].voice, value: sel.value,
        missing: [...sel.options].filter((o) => o.disabled).map((o) => o.textContent) };
    });
    t.ok(/David/.test(gone.voice) && gone.value === '', 'a picked voice that is gone falls back to automatic', JSON.stringify(gone));
    t.ok(gone.missing.length === 1 && /not on this computer/.test(gone.missing[0]), 'and the list shows it as not on this computer', JSON.stringify(gone.missing));

    // Kept to this PC: not carried to another one in a handoff.
    t.ok(await page.evaluate(() => MACHINE_ONLY_KEYS.includes('jail_alarm_voice')), 'the voice pick stays on this PC');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
