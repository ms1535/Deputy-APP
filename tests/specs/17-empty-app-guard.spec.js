'use strict';
// "I opened the app today, it glitched out and lost all its memory of everything I did,
//  like I hit start fresh but didn't."
//
// Whatever emptied the browser's storage that morning, the app then made it permanent, and
// that part is the app's fault:
//
//   * The holder writes the folder copy every twenty seconds. An app that had just lost its
//     storage would overwrite the last good PostMonitor_Handoff.json with an empty one before
//     anybody had finished reading the screen -- taking the way back with it.
//   * An empty file passed every check on the way in. It has no bad keys and no non-string
//     values, so "pick up shift" or "take over" would wipe a working post and put nothing
//     back. Which is exactly what Start Fresh looks like.
//
// So an empty app is now something the app can recognise, and there are three rules:
//   it never saves over a shift, it never applies one, and it is always offered the way back.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

// What a real shift looks like in storage, and what an emptied browser looks like.
const A_SHIFT = {
  jail_universal_roster: JSON.stringify([{ id: '2604517', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }]),
  jail_timer_state_final: JSON.stringify({ intervalMinutes: 52, log: [{ type: 'event', text: 'BEGINNING COUNT 41', time: new Date().toISOString() }] }),
  jail_rec_round_log: JSON.stringify({ '1A': { name: 'ALPHA, ANDREW', reason: null, timeOut: '0800', timeIn: '0930' } }),
};
const handoffFile = (data, savedBy) => JSON.stringify({
  format: 2, exportDate: new Date().toISOString(), data,
  handoff: { savedAt: new Date().toISOString(), savedBy: savedBy || 'Deputy Simms #1535', post: 'E5', instanceId: 'someone-else' },
});

// Puts a file straight into the fake share, the way the last shift would have left it.
const putHandoff = (page, contents) => page.evaluate((c) => {
  window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json'] = c;
}, contents);
const readShare = (page) => page.evaluate(() =>
  window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json']);

exports.name = 'an emptied app cannot take the shift down with it';

exports.run = async (base, t) => {
  // ---- What counts as a shift --------------------------------------------------------------
  await withApp(base, {}, async (page) => {
    const v = await page.evaluate((shift) => ({
      nothing: isEmptyPayload({}),
      settingsOnly: isEmptyPayload({ jail_alert_style: 'strobe', jail_post_profile: 'cells', jail_instance_id: 'abc' }),
      emptyRoster: isEmptyPayload({ jail_universal_roster: '[]' }),
      emptyLog: isEmptyPayload({ jail_timer_state_final: JSON.stringify({ intervalMinutes: 52, log: [] }) }),
      unreadable: isEmptyPayload({ jail_universal_roster: 'not json' }),
      realShift: isEmptyPayload(shift),
      justARoster: isEmptyPayload({ jail_universal_roster: shift.jail_universal_roster }),
      justTheLog: isEmptyPayload({ jail_timer_state_final: shift.jail_timer_state_final }),
    }), A_SHIFT);

    t.soft(v.nothing, 'nothing at all is empty');
    t.soft(v.settingsOnly, 'settings on their own are not a shift -- they survive a wipe and mean nothing');
    t.soft(v.emptyRoster, 'an empty roster is empty');
    t.soft(v.emptyLog, 'a timer state with no log lines is empty');
    t.soft(v.unreadable, 'and something unreadable is not substance either');
    t.soft(!v.realShift, 'a roster, a log and a rec sheet is a shift');
    t.soft(!v.justARoster, 'so is a roster on its own');
    t.soft(!v.justTheLog, 'so is a shift log on its own');
  });

  // ---- It will not save over a shift --------------------------------------------------------
  // The twenty-second autosave is the dangerous one, so this is the silent path.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile(A_SHIFT));
    const before = await readShare(page);

    const result = await page.evaluate(async () => {
      appAlert = async (m) => { window.__said = m; };
      window.__said = '';
      return { saved: await saveHandoff(true), said: window.__said };
    });
    t.soft(result.saved === false, 'an empty app does not write the folder copy');
    t.eq(await readShare(page), before, 'and the shift that was in there is untouched');
    t.soft(result.said === '', 'the autosave says nothing on screen -- it is not the deputy\'s doing');
    t.soft(/HANDOFF NOT OVERWRITTEN/.test((await page.evaluate(() => log.map((e) => e.text).join('|')))),
      'but the log records that it refused, once');

    // Pressed by hand, it says why, and points at the way back.
    const byHand = await page.evaluate(async () => {
      appConfirm = async () => true;
      appAlert = async (m) => { window.__said = m; };
      window.__said = '';
      await saveHandoff(false);
      return window.__said;
    });
    t.soft(/nothing in it/.test(byHand) && /RESTORE/.test(byHand),
      'pressed by hand it explains itself and names the way back', byHand);
    t.eq(await readShare(page), before, 'still untouched');

    // With a real shift on it, saving works exactly as before.
    await page.evaluate((shift) => {
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
    }, A_SHIFT);
    const ok = await page.evaluate(async () => await saveHandoff(true));
    t.soft(ok === true, 'an app with a shift in it saves normally');
    t.soft(await readShare(page) !== before, 'and the folder copy moves on');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // An empty folder copy is not protected -- there is nothing in it to protect.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile({ jail_alert_style: 'glow' }));
    const wrote = await page.evaluate(async () => {
      appAlert = async () => {};
      localStorage.setItem('jail_universal_roster', JSON.stringify([{ id: '1', cell: '1A', name: 'A, B', tags: [] }]));
      return await saveHandoff(true);
    });
    t.soft(wrote === true, 'a real shift still writes over an empty folder copy');
  });

  // ---- It will not apply one ----------------------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile({ jail_alert_style: 'glow', jail_instance_id: 'x' }));
    const out = await page.evaluate(async (shift) => {
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
      appConfirm = async () => true;
      appAlert = async (m) => { window.__said = m; };
      window.__said = '';
      let reloaded = false;
      await loadHandoff();
      return {
        said: window.__said,
        rosterStillHere: localStorage.getItem('jail_universal_roster'),
        logStillHere: localStorage.getItem('jail_timer_state_final'),
      };
    }, A_SHIFT);

    t.soft(/empty/.test(out.said), 'an empty handoff is refused, and said to be empty', out.said);
    t.soft(/cleared what this app already has/.test(out.said),
      'and it says what it was protecting', out.said);
    t.soft(out.rosterStillHere === A_SHIFT.jail_universal_roster, 'the roster is still here');
    t.soft(out.logStillHere === A_SHIFT.jail_timer_state_final, 'and so is the shift log');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Taking the post over from another computer goes through the same door.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile({}));
    const kept = await page.evaluate(async (shift) => {
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
      appConfirm = async () => true;
      appAlert = async () => {};
      heldBy = { holder: 'other', name: 'Deputy Jones', post: 'E5', at: Date.now() };
      await takeOverPost();
      return localStorage.getItem('jail_universal_roster');
    }, A_SHIFT);
    t.soft(kept === A_SHIFT.jail_universal_roster,
      'taking over from a computer with nothing on it does not wipe this one');
  });

  // ---- And the way back is always offered ---------------------------------------------------
  await withApp(base, {
    init: `(${FAKE_SHARE.toString()})();`
      // Leftovers of the very thing that was lost: an app whose storage went would normally
      // still be suppressed by these two if they happened to survive.
      + `localStorage.setItem('jail_handoff_seen', 'ANY');`,
  }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile(A_SHIFT, 'Deputy Simms #1535'));
    await page.evaluate(() => {
      const seen = JSON.parse(window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json']);
      localStorage.setItem('jail_handoff_seen', seen.handoff.savedAt);   // "already taken"
    });
    await page.evaluate(async () => { await checkForHandoff(); });
    await page.waitForTimeout(200);

    const prompt = await page.evaluate(() => ({
      shown: document.getElementById('handoffPrompt').style.display === 'block',
      text: document.getElementById('handoffPromptText').textContent,
    }));
    t.soft(prompt.shown, 'an app that opened empty is offered the folder copy even so');
    t.soft(/opened with nothing in it/.test(prompt.text),
      'and the wording says what happened, not "previous shift available"', prompt.text);
    t.soft(/Pick Up Shift to get it back/.test(prompt.text), 'and what to press', prompt.text);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // A working post is not nagged: the suppressions still hold when there is a shift here.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await putHandoff(page, handoffFile(A_SHIFT));
    const shown = await page.evaluate(async (shift) => {
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
      const seen = JSON.parse(window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json']);
      localStorage.setItem('jail_handoff_seen', seen.handoff.savedAt);
      await checkForHandoff();
      return document.getElementById('handoffPrompt').style.display === 'block';
    }, A_SHIFT);
    t.soft(shown === false, 'a working post is still not offered a handoff it already took');
  });
};
