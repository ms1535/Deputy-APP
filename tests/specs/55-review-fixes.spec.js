'use strict';
// Four smaller things from the same code review as spec 54. None of them loses a shift, but
// each is the app doing something it should not, and each is a one-line regression away.
//
// 1. Picking up a handoff compared post names as raw text, so a folder saved on "E5 ROSTER"
//    asked an E5 app "take another unit's shift?" -- the question that has to mean something
//    the one time it is really another unit. The folder stamp already knew they were one unit.
// 2. The end-of-shift backup check read and parsed all of storage BEFORE asking whether the
//    snapshot had already been taken -- once a second, from shift end until the times changed.
// 3. RESET cleared the ticker but left its handle set, so the watchdog took it for a running
//    clock and the page was driven every five seconds instead of every one.
// 4. The "automatic backup saved" line was drawn but not saved, and it is usually the last
//    line of the shift -- written in the minute before the app is closed.

const { withApp, autoAnswer } = require('../lib');

exports.name = 'review fixes: handoff unit, backup check order, reset, backup log line';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      // ---- 1. Same unit, different spelling ----------------------------------------------------
      const titles = await page.evaluate(async () => {
        const seen = [];
        appConfirm = async (msg, title) => { seen.push(title); return true; };
        appAlert = async (msg, title) => { seen.push('alert:' + (title || '')); };
        // Stop short of wiping storage and reloading -- this is about the question, not the load.
        replaceAppStorage = () => 'stopped-for-test';
        document.getElementById('postInput').value = 'E5';
        const payload = { format: 2, handoff: { post: 'E5 ROSTER', savedAt: new Date().toISOString() },
          data: { jail_universal_roster: JSON.stringify([{ id: '1', cell: '1A', name: 'A, B', tags: [] }]) } };
        await applyHandoffPayload(payload);
        const same = seen.slice();
        seen.length = 0;
        payload.handoff.post = 'B4';
        await applyHandoffPayload(payload);
        return { same, other: seen.slice() };
      });
      t.ok(titles.same.indexOf('Different Unit') === -1,
        '"E5 ROSTER" and "E5" are the same unit -- no wrong-unit question', JSON.stringify(titles.same));
      t.ok(titles.other.indexOf('Different Unit') !== -1,
        'a real other unit (B4) is still asked about', JSON.stringify(titles.other));

      // ---- 2. The cheap checks first -----------------------------------------------------------
      const reads = await page.evaluate(async () => {
        const end = new Date(Date.now() - 60000);
        document.getElementById('shiftEndInput').value =
          String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0');
        autoBackupEnabled = true;
        localStorage.setItem('jail_last_auto_backup', getShiftEndDate().toISOString());
        let n = 0;
        const real = currentAppData;
        currentAppData = () => { n++; return real(); };
        for (let i = 0; i < 5; i++) await maybeAutoBackup();
        currentAppData = real;
        return n;
      });
      t.eq(reads, 0, 'once this shift is backed up, storage is not re-read every second');
    });

  // ---- 3. RESET leaves no half-dead ticker behind ---------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` + autoAnswer('ok') },
    async (page) => {
      await page.evaluate(() => { deadline = Date.now() + 600000; startTicker(); });
      await page.evaluate(() => document.getElementById('clearBtn').click());
      await page.waitForFunction(() => deadline === null, null, { timeout: 5000 });
      t.eq(await page.evaluate(() => tickHandle), null, 'after RESET the ticker handle is cleared, not left dangling');
    });

  // ---- 4. The backup line is saved, not just drawn --------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page) => {
      const saved = await page.evaluate(async () => {
        handoffDirHandle = null;
        autoBackupEnabled = true;
        localStorage.setItem('jail_universal_roster', JSON.stringify([{ id: '1', cell: '1A', name: 'A, B', tags: [] }]));
        const end = new Date(Date.now() - 60000);
        document.getElementById('shiftEndInput').value =
          String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0');
        downloadBackup = () => {};
        await maybeAutoBackup();
        return localStorage.getItem('jail_timer_state_final') || '';
      });
      t.ok(/AUTOMATIC END-OF-SHIFT BACKUP SAVED/.test(saved),
        'the "backup saved" log line is in storage straight away');
    });
};
