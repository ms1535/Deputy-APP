'use strict';
// "I also forgot to check my own box to alert a round if the window isn't up and almost missed
//  it."
//
// The Windows alert is the only channel that reaches a deputy with the app buried behind three
// windows -- the sound can be swallowed by a background tab, and a flashing clock nobody can see
// is not an alarm. It went in as an opt-in switch in Post Settings, deliberately, because
// springing a browser permission box on first open put it on top of the folder permission, and
// a permission box nobody went looking for gets dismissed on reflex.
//
// That was the right call about WHERE not to ask and the wrong call about whether to ask at all.
// A safety net that only works if you remember to go into settings and turn it on is a safety
// net that is off on the day you need it -- which is exactly what happened, to the person who
// asked for the feature.
//
// So the decision moves to the start of the shift: a tick box, ticked, in a dialog the deputy
// opened on purpose, with Windows asked only once they press Start.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// Chrome's Notification, faked, because a headless browser has no Windows to ask.
const fakeNotify = (permission, answer) => `
  window.__asked = 0;
  window.Notification = function (title, opts) { window.__shown = { title: title, opts: opts }; };
  window.Notification.permission = ${JSON.stringify(permission)};
  window.Notification.requestPermission = async () => {
    window.__asked++;
    window.Notification.permission = ${JSON.stringify(answer || permission)};
    return window.Notification.permission;
  };
`;

const box = (page) => page.evaluate(() => {
  const b = document.getElementById('soNotify');
  return { there: !!b, checked: b.checked, disabled: b.disabled,
           hint: document.getElementById('soNotifyHint').textContent.replace(/\s+/g, ' ').trim() };
});

// Fills the shift-start dialog and presses Start.
const start = (page, tick) => page.evaluate(async (want) => {
  window.__said = [];
  appAlert = async (m) => { window.__said.push(m); };
  appConfirm = async () => true;
  await openShiftStart({ skipFolderGate: true });
  document.getElementById('soDeputy').value = 'Dep. Smith #402';
  document.getElementById('soLastRound').value = '06:30';
  document.getElementById('soCount').value = '29';
  if (want !== null) document.getElementById('soNotify').checked = want;
  await submitShiftStart();
  return {
    said: window.__said,
    setting: localStorage.getItem('jail_notify_overdue'),
    asked: window.__asked,
    settingsBox: document.getElementById('notifyToggle').checked,
    live: notifyEnabled(),
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, tick);

exports.name = 'the Windows alert is decided at the start of the shift';

exports.run = async (base, t) => {
  // ---- Never touched it before ---------------------------------------------------------------
  // The case that bit. Not having been told a switch exists is not the same as having said no.
  await withApp(base, { init: seeded(fakeNotify('default', 'granted')) },
    async (page, pageErrors) => {
      await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
      const b = await box(page);
      t.soft(b.there, 'the alert is on the shift-start dialog, not only in Post Settings');
      t.soft(b.checked,
        'and it is ticked for somebody who has never touched it -- a safety net that has to be '
        + 'found in settings is off on the day it matters', JSON.stringify(b));
      t.soft(!b.disabled, 'and it can be turned off, because it is still their call');

      // Nothing has been asked of Windows yet: the dialog is open, Start has not been pressed.
      t.eq(await page.evaluate(() => window.__asked), 0,
        'Windows is not asked while the dialog is merely open');

      const out = await start(page, null);
      t.eq(out.asked, 1, 'pressing Start is what asks Windows, once');
      t.eq(out.setting, 'on', 'and the alert is on for the shift');
      t.soft(out.settingsBox, 'with the Post Settings switch showing the same thing');
      t.soft(/WINDOWS ALERTS: ON for this shift/.test(out.events.join('|')),
        'and the log says the channel was live -- the first question after a missed round',
        out.events.join('|'));

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- Turned off on purpose stays off ---------------------------------------------------------
  await withApp(base, {
    init: seeded(fakeNotify('default', 'granted') + `localStorage.setItem('jail_notify_overdue','off');`),
  }, async (page) => {
    await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
    const b = await box(page);
    t.soft(!b.checked,
      'somebody who turned it off is not re-ticked every shift -- that is a decision, not a gap',
      JSON.stringify(b));
    const out = await start(page, null);
    t.eq(out.asked, 0, 'and Windows is not asked');
    t.eq(out.setting, 'off', 'it stays off');
    t.soft(/WINDOWS ALERTS: OFF for this shift -- the alarm is sound and screen only/
      .test(out.events.join('|')),
      'with the log saying so plainly, rather than saying nothing', out.events.join('|'));
  });

  // Unticking it at shift start turns it off.
  await withApp(base, {
    init: seeded(fakeNotify('granted') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    const out = await start(page, false);
    t.eq(out.setting, 'off', 'unticking it turns it off');
    t.soft(!out.settingsBox, 'and Post Settings agrees');
  });

  // Already on and already granted: nothing is asked at all.
  await withApp(base, {
    init: seeded(fakeNotify('granted') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
    const b = await box(page);
    t.soft(b.checked, 'a shift that already has it on comes up ticked', JSON.stringify(b));
    t.soft(/Already on/.test(b.hint), 'and says nothing will be asked', b.hint);
    const out = await start(page, null);
    t.eq(out.asked, 0, 'and nothing is asked -- most shifts this is one glance and no dialog');
    t.eq(out.setting, 'on', 'still on');
  });

  // ---- Ticked it and Windows said no ------------------------------------------------------------
  // The one that must not pass quietly. Saying nothing here is the original failure in a
  // different costume: the deputy walks away believing they are covered.
  await withApp(base, { init: seeded(fakeNotify('default', 'denied')) }, async (page) => {
    const out = await start(page, true);
    t.soft(!out.live, 'a refusal leaves the alert genuinely off rather than pretending',
      JSON.stringify(out));
    t.eq(out.setting, 'on',
      'but what they asked for is recorded as asked for -- the browser refusing is not them '
      + 'changing their mind, and if the block lifts it works without being switched on again');
    t.soft(!out.settingsBox, 'the switch does not claim to be covering them', JSON.stringify(out));
    t.soft(out.said.some((m) => /could not be turned on/.test(m)),
      'and the deputy is told, because they just asked for it', JSON.stringify(out.said));
    t.soft(out.said.some((m) => /taskbar/.test(m)),
      'in terms of what still reaches them instead', JSON.stringify(out.said));
    t.soft(/WINDOWS ALERTS: OFF for this shift/.test(out.events.join('|')),
      'and the log records the channel was not live', out.events.join('|'));
  });

  // Already blocked at the browser level: the box says so instead of offering a tick that
  // cannot do anything.
  await withApp(base, { init: seeded(fakeNotify('denied')) }, async (page) => {
    await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
    const b = await box(page);
    t.soft(b.disabled && !b.checked, 'a blocked browser gets a dead tick box, not a false promise',
      JSON.stringify(b));
    t.soft(/taskbar/.test(b.hint),
      'and is told what still reaches them instead of being sent to hunt through settings for a '
      + 'fix this code cannot promise', b.hint);
    const out = await start(page, null);
    t.eq(out.asked, 0, 'nothing is asked of a browser that has already refused');
  });

  // A browser with no Notification at all must not break the shift start.
  await withApp(base, { init: seeded(`delete window.Notification;`) }, async (page, pageErrors) => {
    await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
    const b = await box(page);
    t.soft(b.disabled, 'a browser that cannot do it says so', JSON.stringify(b));
    const out = await page.evaluate(async () => {
      appAlert = async () => {}; appConfirm = async () => true;
      document.getElementById('soDeputy').value = 'Dep. Smith #402';
      document.getElementById('soLastRound').value = '06:30';
      document.getElementById('soCount').value = '29';
      await submitShiftStart();
      return log.filter((e) => e.type === 'event').map((e) => e.text);
    });
    t.soft(/ON SHIFT/.test(out.join('|')), 'and the shift still starts', out.join('|'));
    t.soft(pageErrors.length === 0, 'with no page errors', pageErrors[0]);
  });

  // ---- The switch in Post Settings still works ----------------------------------------------------
  // It is the same setting, and somebody mid-shift who wants it on should not have to start a
  // shift again to get it.
  await withApp(base, { init: seeded(fakeNotify('default', 'granted')) }, async (page) => {
    const out = await page.evaluate(async () => {
      await toggleOverdueNotifications(true);
      return { setting: localStorage.getItem('jail_notify_overdue'), asked: window.__asked };
    });
    t.eq(out.setting, 'on', 'Post Settings still turns it on mid-shift');
    t.eq(out.asked, 1, 'asking Windows once');
  });

  // ---- Closed and reopened mid-shift ------------------------------------------------------------
  // "Whenever post monitor closes and is reopened in the middle of a shift, it doesn't retick
  //  the box."
  //
  // Worse than not re-ticking: it was ERASING the setting. This is a file:// page, so the
  // notification grant does not survive the app being closed -- exactly like the unit folder's.
  // On reopen the permission read back as "default", the app took that for "revoked", unticked
  // the box AND wrote 'off' to storage. The deputy's own choice was destroyed every single time
  // they closed the app, and then the shift-start box came up unticked because 'off' reads as a
  // deliberate no.
  await withApp(base, {
    init: seeded(fakeNotify('default', 'granted') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    const onLoad = await page.evaluate(() => ({
      setting: localStorage.getItem('jail_notify_overdue'),
      ticked: document.getElementById('notifyToggle').checked,
      hint: document.getElementById('notifyHint').textContent.replace(/\s+/g, ' ').trim(),
      live: notifyEnabled(),
      wanted: notifyWanted(),
    }));
    t.eq(onLoad.setting, 'on',
      'reopening does NOT overwrite the setting -- a permission that changes on its own must '
      + 'never rewrite a choice the deputy made');
    t.soft(onLoad.ticked, 'the switch still reads as on', JSON.stringify(onLoad));
    t.soft(onLoad.wanted && !onLoad.live,
      'while the app knows perfectly well it is not armed yet -- two facts, not one',
      JSON.stringify(onLoad));
    t.soft(/touch anything on the page/.test(onLoad.hint),
      'and says how it comes back, in the same terms as the folder', onLoad.hint);

    // The first touch anywhere puts it back, exactly like the unit folder.
    const after = await page.evaluate(async () => {
      handoffNeedsReallow = false;
      document.body.click();
      await new Promise((r) => setTimeout(r, 30));
      return { asked: window.__asked, live: notifyEnabled(),
               setting: localStorage.getItem('jail_notify_overdue') };
    });
    t.eq(after.asked, 1, 'the first click asks Windows to allow it again');
    t.soft(after.live, 'and it is armed', JSON.stringify(after));
    t.eq(after.setting, 'on', 'with the setting still on');
  });

  // And having survived the reopen, the next shift start comes up ticked -- which is the thing
  // that was actually reported.
  await withApp(base, {
    init: seeded(fakeNotify('default', 'granted') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    await page.evaluate(() => openShiftStart({ skipFolderGate: true }));
    const b = await box(page);
    t.soft(b.checked,
      'the shift-start box is ticked after a close and reopen, because the setting survived it',
      JSON.stringify(b));
  });

  // The folder gets the screen to itself. Two browser permission boxes off one click is how
  // both get dismissed, and the folder is the one that matters more.
  await withApp(base, {
    init: seeded(fakeNotify('default', 'granted') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    const out = await page.evaluate(async () => {
      handoffNeedsReallow = true;
      document.body.click();
      await new Promise((r) => setTimeout(r, 30));
      const whileFolderPending = window.__asked;
      handoffNeedsReallow = false;      // folder sorted
      document.body.click();
      await new Promise((r) => setTimeout(r, 30));
      return { whileFolderPending, after: window.__asked };
    });
    t.eq(out.whileFolderPending, 0, 'nothing is asked while the folder is still waiting');
    t.eq(out.after, 1, 'and the next touch asks, once the folder has had its turn');
  });

  // Genuinely blocked at browser level: shown unticked, because a ticked box says "covered".
  // But the setting is kept, so fixing it in site settings brings it back without anybody
  // having to remember to switch it on again.
  await withApp(base, {
    init: seeded(fakeNotify('denied') + `localStorage.setItem('jail_notify_overdue','on');`),
  }, async (page) => {
    const out = await page.evaluate(() => ({
      setting: localStorage.getItem('jail_notify_overdue'),
      ticked: document.getElementById('notifyToggle').checked,
      hint: document.getElementById('notifyHint').textContent.replace(/\s+/g, ' ').trim(),
      asked: window.__asked,
    }));
    t.eq(out.setting, 'on', 'a block does not erase the setting either');
    t.soft(!out.ticked, 'but the box does not claim to be covering them', JSON.stringify(out));
    t.soft(/will not allow Windows alerts/.test(out.hint),
      'and says plainly that it is the browser refusing, not something they did', out.hint);
    t.eq(out.asked, 0, 'nothing is asked of a browser that has already refused');
  });
};
