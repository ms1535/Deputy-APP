'use strict';
// "Sometimes I'm clicking away wondering why it's not responding, to find the notice box is in
//  the top left corner needing attention, but it blends in so well I don't notice it."
//
// The box in the top-left is the browser's own permission popup (the unit folder, Windows
// alerts). The page cannot restyle it, so while one is waiting the app puts a bright bar in that
// corner pointing at it. And a real fault behind it: the folder ask was timed like a share
// check -- four seconds -- so a deputy slower than that to press Allow was told the share was
// down, and the form went to Downloads while the popup was still waiting.
//
// The app's own question boxes get an amber edge and glow so they never blend in either.

const { withApp } = require('../lib');

exports.name = "the browser's permission popup is pointed at, and a slow Allow is not a dead share";

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    // A folder whose permission has lapsed; Allow is pressed six seconds after the popup opens.
    const r = await page.evaluate(async () => {
      let answered = null;
      const slow = {
        name: 'Deputy APP', kind: 'directory',
        queryPermission: async () => 'prompt',
        requestPermission: () => new Promise((res) => { answered = () => res('granted'); }),
      };
      handoffDirHandle = slow;
      const pending = handoffPermission(slow, true);
      await new Promise((r) => setTimeout(r, 700));
      const barWhileWaiting = document.getElementById('browserAskBar').classList.contains('open');
      await new Promise((r) => setTimeout(r, 5500));          // past the old four-second limit
      answered();
      const ok = await pending;
      return { ok, barWhileWaiting, barAfter: document.getElementById('browserAskBar').classList.contains('open'),
               unreachable: log.some((e) => /UNIT FOLDER UNREACHABLE/.test(e.text || '')) };
    });
    t.ok(r.barWhileWaiting, 'while the browser popup waits, a bar points at it');
    t.ok(r.ok && !r.unreachable, 'Allow pressed after six seconds still counts -- not a dead share', JSON.stringify(r));
    t.eq(r.barAfter, false, 'the bar goes once it is answered');

    // Already granted: no popup, so no bar.
    const quick = await page.evaluate(async () => {
      const seen = [];
      const obs = new MutationObserver(() => seen.push(document.getElementById('browserAskBar').className));
      obs.observe(document.getElementById('browserAskBar'), { attributes: true });
      await handoffPermission({ queryPermission: async () => 'prompt', requestPermission: async () => 'granted' }, true);
      await new Promise((r) => setTimeout(r, 500));
      obs.disconnect();
      return seen.some((c) => /open/.test(c));
    });
    t.eq(quick, false, 'an answer that comes straight back never flashes the bar');

    // The app's own boxes stand out.
    const border = await page.evaluate(() => {
      appConfirm('Test?', 'Test', false, 'Yes', 'No');
      const box = document.querySelector('#modalOverlay .modal-box');
      return getComputedStyle(box).borderTopColor;
    });
    t.ok(/217, 164, 65/.test(border), 'the app’s own question box has an amber edge', border);
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
