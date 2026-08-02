'use strict';
// The overdue cue is the whole point of the app. Both alert styles are CSS animations, so the
// usual blanket
//
//   @media (prefers-reduced-motion: reduce) { * { animation-duration: 0.01ms !important; ... } }
//
// freezes them on their first frame and the alarm is silently dead -- on Windows that
// preference is on whenever "Animation effects" is switched off in accessibility settings, and
// nobody finds out until a round goes late. Reduced motion is honoured by making the cue
// static instead, not by removing it.
//
// This has been reverted once by an outside edit.

const { withApp } = require('../lib');

const goOverdue = (style) => `(async () => {
  localStorage.setItem('jail_alert_style', ${JSON.stringify(style)});
  loadAlertStyle();
  document.getElementById('shiftStartInput').value = '07:00';
  const e = new Date(Date.now() + 6 * 3600000);
  document.getElementById('shiftEndInput').value =
    String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
  lastRoundCompleteTime = new Date(Date.now() - 3600000);
  deadline = Date.now() - 5000;
  isOnRound = false;
  heldOverShiftMs = null;
  window.__osc = 0;
  startTicker();
  tick();
  await new Promise(r => setTimeout(r, 2200));
})()`;

const countTones = () => {
  window.__osc = 0;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  const orig = C.prototype.createOscillator;
  C.prototype.createOscillator = function () { window.__osc++; return orig.apply(this, arguments); };
};

exports.name = 'the overdue alarm survives reduced motion';

exports.run = async (base, t) => {
  for (const reduced of [false, true]) {
    const how = reduced ? 'reduce-motion ON' : 'reduce-motion off';
    await withApp(base, {
      context: reduced ? { reducedMotion: 'reduce' } : {},
      init: `(${countTones.toString()})();`,
    }, async (page) => {
      for (const style of ['glow', 'strobe']) {
        await page.evaluate(goOverdue(style));
        const v = await page.evaluate((s) => {
          const panel = document.getElementById('clockPanel');
          const cs = getComputedStyle(panel), bs = getComputedStyle(document.body);
          return {
            classOn: s === 'glow'
              ? panel.classList.contains('overdue-glow')
              : document.body.classList.contains('flash-bg'),
            moving: (s === 'glow' ? cs.animationIterationCount : bs.animationIterationCount) === 'infinite',
            staticRed: s === 'glow'
              ? cs.borderColor === 'rgb(217, 83, 79)'
              : bs.backgroundColor === 'rgb(204, 0, 0)',
            tones: window.__osc,
          };
        }, style);

        t.soft(v.classOn, `${how}, ${style}: the overdue cue is applied`);
        t.soft(v.moving || v.staticRed,
          `${how}, ${style}: the cue is actually visible -- animating, or static red`,
          `animating=${v.moving} staticRed=${v.staticRed}`);
        if (reduced) {
          t.soft(!v.moving, `${how}, ${style}: nothing is flashing`);
          t.soft(v.staticRed, `${how}, ${style}: replaced by a static red, not a frozen frame`);
        } else {
          t.soft(v.moving, `${how}, ${style}: the animation runs normally`);
        }
        t.soft(v.tones > 0, `${how}, ${style}: it is still making noise`, `tones=${v.tones}`);
      }
    });
  }
};
