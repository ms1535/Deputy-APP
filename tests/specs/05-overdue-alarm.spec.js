'use strict';
// The overdue cue is the whole point of the app. Both alert styles are CSS animations, so the
// usual blanket
//
//   @media (prefers-reduced-motion: reduce) { * { animation-duration: 0.01ms !important; ... } }
//
// freezes them on their first frame and the alarm is silently dead -- on Windows that
// preference is on whenever "Animation effects" is switched off in accessibility settings, and
// nobody finds out until a round goes late.
//
// This has been reverted once by an outside edit.
//
// Two things changed here in .118, both because the deputy said the strobe wasn't working:
//
// 1. The strobe flashed the BODY background, which only shows where the page isn't covered --
//    measured at 15% of a real screen, a flickering frame round the edges. It is its own
//    full-screen layer now, so this checks coverage rather than a colour on <body>.
// 2. The strobe is no longer stilled under reduced motion. The glow still is: it's the
//    default and nobody opted into motion. But the strobe is chosen by hand next to a warning
//    about what it does, and that specific answer beats a general OS preference that gets
//    switched on for battery or by IT policy.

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
        const v = await page.evaluate(async (s) => {
          const panel = document.getElementById('clockPanel');
          const layer = document.getElementById('strobeLayer');
          // Sample the strobe layer across a cycle -- one reading can't tell a flash from a
          // frozen frame.
          const seen = [];
          for (let i = 0; i < 14; i++) {
            seen.push(getComputedStyle(layer).backgroundColor);
            await new Promise((r) => setTimeout(r, 60));
          }
          const cs = getComputedStyle(panel), ls = getComputedStyle(layer);
          const rc = layer.getBoundingClientRect();
          return {
            classOn: s === 'glow'
              ? panel.classList.contains('overdue-glow')
              : document.body.classList.contains('flash-bg'),
            glowMoving: cs.animationIterationCount === 'infinite',
            glowStaticRed: cs.borderColor === 'rgb(217, 83, 79)',
            layerShown: ls.display !== 'none',
            layerCoverPct: Math.round(100 * (rc.width * rc.height) / (window.innerWidth * window.innerHeight)),
            layerClickThrough: ls.pointerEvents === 'none',
            layerColours: [...new Set(seen)].length,
            tones: window.__osc,
          };
        }, style);

        t.soft(v.classOn, `${how}, ${style}: the overdue cue is applied`);
        t.soft(v.tones > 0, `${how}, ${style}: it is still making noise`, `tones=${v.tones}`);

        if (style === 'glow') {
          t.soft(v.glowMoving || v.glowStaticRed, `${how}, glow: the cue is visible`,
            `animating=${v.glowMoving} staticRed=${v.glowStaticRed}`);
          t.soft(!v.layerShown, `${how}, glow: the strobe layer stays out of the way`);
          if (reduced) {
            t.soft(!v.glowMoving, `${how}, glow: nothing is animating`);
            t.soft(v.glowStaticRed, `${how}, glow: replaced by a static red, not a frozen frame`);
          } else {
            t.soft(v.glowMoving, `${how}, glow: the animation runs normally`);
          }
        } else {
          // The whole point of the rewrite: it has to cover the screen, not the gaps.
          t.soft(v.layerShown, `${how}, strobe: the strobe layer is showing`);
          t.soft(v.layerCoverPct >= 99, `${how}, strobe: it covers the whole screen`,
            `covers ${v.layerCoverPct}%`);
          t.soft(v.layerClickThrough, `${how}, strobe: it never swallows a click`);
          t.soft(v.layerColours > 1, `${how}, strobe: it is actually flashing`,
            `${v.layerColours} colour(s) across a cycle`);
          t.soft(!v.glowMoving, `${how}, strobe: the glow isn't running as well`);
        }
      }
    });
  }
};
