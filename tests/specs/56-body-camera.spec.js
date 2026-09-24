'use strict';
// "Remind us each time we get up that we have a body camera and it's powered on."
// Then: "it's not enough for me though, I have ADHD" -- and asked for blue in the red and white
// flashing, the round button saying something about the camera, a full-screen stop, and the
// reminder spoken out loud.
//
//   Coming due -- the round button flashes blue and reads BODY CAM ON; the overdue strobe runs
//                 red / white / blue and the glow alternates red and blue; a blue line under
//                 the clock says it in words.
//   Getting up -- a full-screen blue stop that only I HAVE IT ON clears, and "Body camera" is
//                 said out loud with a voice that lives on this computer (never a network one).
//
// The stop comes up after the round is stamped, so the round time is the press. Nothing about
// the camera goes in the shift log. Post Settings: full / quiet / box / off.

const { withApp } = require('../lib');

// Records what would have been said, and offers one local and one network voice so the choice
// between them can be checked.
const FAKE_SPEECH = `
  window.__said = [];
  const voices = [
    { name: 'Google US English', lang: 'en-US', localService: false },
    { name: 'Microsoft Zira', lang: 'en-US', localService: true },
  ];
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices, speak: (u) => window.__said.push({ text: u.text, voice: u.voice && u.voice.name }),
    cancel: () => {}, addEventListener: () => {},
  }});
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
`;

const MID_SHIFT = () => {
  document.getElementById('shiftStartInput').value = '07:00';
  const e = new Date(Date.now() + 6 * 3600000);
  document.getElementById('shiftEndInput').value =
    String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
  lastRoundCompleteTime = new Date(Date.now() - 3600000);
  isOnRound = false;
  heldOverShiftMs = null;
  warningSelect.value = '5';
};

const view = (page) => page.evaluate(() => ({
  line: getComputedStyle(document.getElementById('bodyCamNote')).display !== 'none',
  lineText: document.getElementById('bodyCamText').textContent,
  stop: document.getElementById('bodyCamStop').classList.contains('open'),
  btn: masterBtn.textContent,
  btnFlash: masterBtn.classList.contains('cam-due'),
  camOn: document.body.classList.contains('cam-on'),
  strobeAnim: getComputedStyle(document.getElementById('strobeLayer')).animationName,
  glowAnim: getComputedStyle(clockPanel).animationName,
  said: window.__said.slice(),
}));

exports.name = 'the body camera reminder when getting up';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` + FAKE_SPEECH },
    async (page, pageErrors) => {
      await page.evaluate(MID_SHIFT);

      // ---- A long way off: the button names the camera, nothing flashes -----------------------
      await page.evaluate(() => { deadline = Date.now() + 30 * 60000; tick(); });
      let v = await view(page);
      t.ok(/body cam on/i.test(v.btn) && /Start Next Round \(Get Up\)/.test(v.btn),
        'the round button always says BODY CAM ON as well as what it does', v.btn);
      t.eq(v.btnFlash, false, 'it does not flash while the round is a long way off');
      t.eq(v.line, false, 'and there is no blue line yet');

      // ---- Coming due -----------------------------------------------------------------------
      await page.evaluate(() => { deadline = Date.now() + 2 * 60000; tick(); });
      v = await view(page);
      t.ok(v.btnFlash, 'while the round is coming due the round button flashes blue');
      t.ok(v.line && /before you get up/i.test(v.lineText), 'and the blue line says to have the camera on', v.lineText);

      // ---- Overdue: blue in the strobe and the glow -----------------------------------------
      await page.evaluate(() => {
        localStorage.setItem('jail_alert_style', 'strobe'); loadAlertStyle();
        deadline = Date.now() - 5000; tick();
      });
      v = await view(page);
      t.eq(v.strobeAnim, 'bg-strobe-cam', 'the overdue strobe runs red, white and blue');
      t.ok(v.btnFlash, 'the round button is still flashing blue');
      await page.evaluate(() => {
        localStorage.setItem('jail_alert_style', 'glow'); loadAlertStyle(); tick();
      });
      t.eq((await view(page)).glowAnim, 'overdue-glow-cam', 'the overdue glow alternates red and blue');

      // ---- Getting up: the full-screen stop, spoken -----------------------------------------
      const logBefore = await page.evaluate(() => log.length);
      // The early warning is spoken now too (spec 57); only what getting up says is checked here.
      await page.evaluate(() => { window.__said = []; });
      await page.click('#masterBtn');
      await page.waitForTimeout(150);
      v = await view(page);
      t.ok(v.stop, 'pressing the round button brings up the full-screen body camera stop');
      t.eq(await page.evaluate(() => isOnRound), true, 'and the round has already started underneath it');
      t.ok(v.said.length === 1 && /body camera/i.test(v.said[0].text), '"Body camera" is said out loud', JSON.stringify(v.said));
      t.eq(v.said[0] && v.said[0].voice, 'Microsoft Zira', 'with the voice on this computer, never the network one');
      t.eq(await page.evaluate(() => document.activeElement && document.activeElement.id), 'bodyCamStopBtn',
        'the I HAVE IT ON button has the focus, so Enter answers it');

      // Nothing gets past it but the button.
      const topAtButton = await page.evaluate(() => {
        const r = masterBtn.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!(el && el.closest('#bodyCamStop'));
      });
      t.ok(topAtButton, 'the stop covers the round button -- it has to be answered');

      await page.click('#bodyCamStopBtn');
      v = await view(page);
      t.eq(v.stop, false, 'I HAVE IT ON clears it');
      t.eq(await page.evaluate(() => isOnRound), true, 'and the round carries on');
      const added = await page.evaluate((k) => log.slice(k).map((e) => e.text || e.type).join(' | '), logBefore);
      t.ok(!/CAMERA/i.test(added), 'nothing about the camera goes in the shift log', added);

      // ---- A tray pass opens a round with no click on the round button -- still stopped -------
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));   // sit down
      await page.evaluate(() => handleToggle('TRAYS'));
      t.ok((await view(page)).stop, 'a round opened by the tray button gets the stop too');
      // Finishing the round without answering clears it anyway.
      await page.evaluate(() => handleToggle('TRAYS'));
      t.eq((await view(page)).stop, false, 'finishing the round clears an unanswered stop');

      // ---- Quiet: the stop, no voice -------------------------------------------------------
      await page.evaluate(() => {
        const sel = document.getElementById('bodyCamToggle');
        sel.value = 'quiet'; sel.dispatchEvent(new Event('change'));
        window.__said = [];
        toggleRound({ skipInventoryPrompt: true });
      });
      v = await view(page);
      t.ok(v.stop && v.said.length === 0, 'quiet: the stop comes up, nothing is said');
      await page.click('#bodyCamStopBtn');
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));

      // ---- Box: the first version, the line under the clock --------------------------------
      await page.evaluate(() => {
        const sel = document.getElementById('bodyCamToggle');
        sel.value = 'box'; sel.dispatchEvent(new Event('change'));
        toggleRound({ skipInventoryPrompt: true }); tick();
      });
      v = await view(page);
      t.ok(!v.stop && v.line && /powered on\?/.test(v.lineText), 'box: no full screen, the line under the clock asks', v.lineText);
      await page.click('#bodyCamAck');
      await page.evaluate(() => tick());
      t.eq((await view(page)).line, false, "box: IT'S ON clears it");
      await page.evaluate(() => toggleRound({ skipInventoryPrompt: true }));

      // ---- Off, and remembered -------------------------------------------------------------
      await page.evaluate(() => {
        const sel = document.getElementById('bodyCamToggle');
        sel.value = 'off'; sel.dispatchEvent(new Event('change'));
        localStorage.setItem('jail_alert_style', 'strobe'); loadAlertStyle();
        deadline = Date.now() - 5000; tick();
      });
      v = await view(page);
      t.ok(!v.camOn && !v.btnFlash && !/body cam/i.test(v.btn) && v.strobeAnim === 'bg-strobe',
        'off: plain button, plain red/white strobe', JSON.stringify(v));
      await page.evaluate(() => { toggleRound({ skipInventoryPrompt: true }); tick(); });
      t.eq((await view(page)).stop, false, 'off: no stop when getting up');
      t.eq(await page.evaluate(() => localStorage.getItem('jail_bodycam_reminder')), 'off', 'the setting is saved');

      t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
    });

  // ---- The first version's saved 'on' becomes the full reminder ------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_bodycam_reminder','on');` + FAKE_SPEECH },
    async (page) => {
      t.eq(await page.evaluate(() => document.getElementById('bodyCamToggle').value), 'full',
        "a reminder saved as 'on' by the first version comes back as full screen + spoken");
    });

  // ---- No local voice: a chime, and no network voice ------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` + FAKE_SPEECH.replace(
      "{ name: 'Microsoft Zira', lang: 'en-US', localService: true },", '') },
    async (page) => {
      await page.evaluate(MID_SHIFT);
      const said = await page.evaluate(() => { deadline = Date.now() - 5000; toggleRound({ skipInventoryPrompt: true }); return window.__said.length; });
      t.eq(said, 0, 'with only a network voice available nothing is spoken');
    });
};
