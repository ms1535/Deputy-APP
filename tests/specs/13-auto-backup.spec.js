'use strict';
// The automatic end-of-shift snapshot.
//
// This one is invisible when it works and invisible when it doesn't, which is the whole
// problem with it. It fires once per shift, from the ticker, a second after the shift end
// time passes -- so the thing that must never happen is the app recording "this shift is
// backed up" when nothing reached the disk. Until .130 it did exactly that: the marker was
// written before the first await, so a share that hung or a tab closed mid-write left the
// shift stamped as done and nothing ever tried again.
//
// The marker was there for a reason though -- the ticker calls this every second, so
// without something claimed up front, a slow write gets a second write started on top of
// it. Two guards now, doing two different jobs, and this spec pins both.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

// Shift ended a couple of minutes ago, and there is something worth saving. The deadline and
// the ticker come with it: the ticker is what calls this, and it only runs on a post whose
// timer has been started -- which is any shift that has actually been worked.
const SHIFT_IS_OVER = () => {
  const end = new Date(Date.now() - 2 * 60000);
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  document.getElementById('shiftEndInput').value = hhmm(end);
  document.getElementById('shiftStartInput').value = hhmm(new Date(end.getTime() - 8 * 3600000));
  document.getElementById('postInput').value = 'E5';
  log.push({ type: 'event', time: new Date(), text: 'SOMETHING HAPPENED THIS SHIFT' });
  deadline = Date.now() + 600000;
  // The snapshot is built from stored state, and the guard deciding whether there is anything
  // worth snapshotting now reads the same thing. A running app persists continuously; a test
  // that only pushes to the in-memory log has, correctly, nothing to back up.
  saveState();
  startTicker();
};

const marker = (page) => page.evaluate(() => localStorage.getItem('jail_last_auto_backup'));
const handoffFiles = (page) => page.evaluate(() =>
  Object.keys(window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files));
const backupLines = (page) => page.evaluate(() =>
  log.filter((e) => /AUTOMATIC END-OF-SHIFT BACKUP/.test(e.text || '')).map((e) => e.text));

exports.name = 'the automatic end-of-shift backup';

exports.run = async (base, t) => {
  // ---- What the marker is actually worth --------------------------------------------------
  // On the share it means the file is down: createWritable/write/close all came back. Down the
  // Downloads fallback it cannot mean that -- a page starts a download and is never told
  // whether it landed. Retrying something unconfirmable once a minute for the rest of the
  // shift would be worse, so it is recorded and then said out loud, rather than counted as a
  // backup taken and forgotten about.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await page.evaluate(async () => {
        // No folder linked, so the fallback is the only path.
        handoffDirHandle = null;
        autoBackupEnabled = true;
        currentRoster = [{ id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
        // The snapshot is built from stored state, and the guard that decides whether there is
        // anything worth snapshotting now reads the same thing -- so a roster that only exists
        // in a variable is, correctly, nothing to back up.
        localStorage.setItem('jail_universal_roster', JSON.stringify(currentRoster));
        const end = new Date(Date.now() - 60000);
        document.getElementById('shiftEndInput').value =
          String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0');
        let downloads = 0;
        downloadBackup = () => { downloads++; };
        await maybeAutoBackup();
        updateDataHealth();
        return {
          downloads,
          where: localStorage.getItem('jail_last_auto_backup_where'),
          marked: localStorage.getItem('jail_last_auto_backup') !== null,
          health: document.getElementById('dataHealth').textContent,
          cls: document.getElementById('dataHealth').className,
          logLine: (log.filter((e) => /AUTOMATIC END-OF-SHIFT BACKUP/.test(e.text || '')).pop() || {}).text,
        };
      });

      t.eq(out.downloads, 1, 'with no folder linked the snapshot goes to Downloads');
      t.soft(out.marked, 'and the shift is marked, so it does not retry a download every minute');
      t.eq(out.where, 'download', 'but where it went is remembered alongside it');
      t.soft(/went to Downloads, not the share/.test(out.health),
        'the health line says the snapshot is not on the share', out.health);
      t.soft(/check it arrived/.test(out.health),
        'and asks the deputy to confirm what the app cannot', out.health);
      t.soft(/warn/.test(out.cls), 'shown as a warning rather than as a healthy backup', out.cls);
      t.soft(/THE APP CANNOT/.test(out.logLine || ''),
        'and the log does not claim the file is down', out.logLine);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- The share hangs mid-write ---------------------------------------------------------
  // A county share dropping off the network doesn't throw, it just stops answering. The
  // deputy goes home, the tab closes, and the snapshot never happened.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await page.evaluate(() => {
      window.__attempts = 0;
      const dir = window.__share.__dirs['Post Monitor Backup-Handoff Folder'];
      dir.getFileHandle = async (n) => ({
        name: n,
        createWritable: async () => { window.__attempts++; return new Promise(() => {}); },
      });
    });
    await page.evaluate(SHIFT_IS_OVER);
    await page.waitForTimeout(3500);   // three or four ticks go by

    t.soft(await marker(page) === null,
      'a write that never finishes does NOT mark the shift as backed up', await marker(page));
    t.eq(await page.evaluate(() => window.__attempts), 1,
      'and the ticker does not stack a second write on top of the first');

    // Reopening is the recovery: nothing was claimed, so it tries again.
    t.soft(await page.evaluate(() => autoBackupInProgress === true),
      'the in-progress guard is what is holding it, not a stored marker');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- It works ---------------------------------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await page.evaluate(SHIFT_IS_OVER);
    await page.waitForTimeout(2000);

    const files = await handoffFiles(page);
    t.soft(files.some((f) => /^Post_Monitor_AutoBackup_E5_\d{4}-\d{2}-\d{2}_\d{4}\.json$/.test(f)),
      'the snapshot lands in the Backup-Handoff folder, named for the shift it ended',
      JSON.stringify(files));
    t.soft(files.some((f) => f === 'PostMonitor_Handoff.json'),
      'and the handoff is written with it', JSON.stringify(files));

    const mk = await marker(page);
    t.soft(!!mk && !isNaN(Date.parse(mk)), 'now the shift is marked as backed up', mk);
    t.soft(mk === await page.evaluate(() => getShiftEndDate().toISOString()),
      'keyed to that shift\'s end time, so reopening later does not redo it', mk);

    const lines = await backupLines(page);
    t.soft(lines.length === 1, 'the log says so, once', JSON.stringify(lines));
    t.soft(/TO THE SHARE FOLDER/.test(lines[0] || ''),
      'and says where it went', lines[0]);

    // Left running past the end of the shift, it does not write one a second.
    await page.waitForTimeout(2500);
    t.soft((await backupLines(page)).length === 1, 'and only once no matter how long the app is left open',
      JSON.stringify(await backupLines(page)));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Everything fails, then comes back --------------------------------------------------
  // Share unreachable and the download blocked too. The shift must stay unmarked so that the
  // next attempt still happens -- but the attempts must not come once a second forever.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await page.evaluate(() => {
      window.__attempts = 0;
      const dir = window.__share.__dirs['Post Monitor Backup-Handoff Folder'];
      // Backup attempts only. The app also reads post_monitor.html out of this folder to see
      // whether the copy on the share is newer than the copy in this window, and counting that
      // as a retry would make this check fail for a reason that has nothing to do with backups.
      dir.getFileHandle = async (n) => {
        if (String(n).toLowerCase() === 'post_monitor.html') throw new Error('no app file here');
        window.__attempts++;
        throw new Error('share is gone');
      };
      downloadBackup = () => { throw new Error('download blocked'); };
    });
    await page.evaluate(SHIFT_IS_OVER);
    await page.waitForTimeout(2500);

    t.soft(await marker(page) === null,
      'a failed write leaves the shift unmarked, so something will try again', await marker(page));
    t.soft((await backupLines(page)).length === 0,
      'and nothing claims in the log that a backup was saved', JSON.stringify(await backupLines(page)));
    t.eq(await page.evaluate(() => window.__attempts), 1,
      'a share that has gone away is not retried once a second');
    t.soft(await page.evaluate(() => autoBackupRetryAt > Date.now()),
      'it backs off instead');
    t.soft(await page.evaluate(() => autoBackupInProgress === false),
      'and the guard is released so the retry can happen at all');

    // The share comes back.
    await page.evaluate(() => {
      const store = window.__share.__dirs['Post Monitor Backup-Handoff Folder'];
      delete store.getFileHandle;
      Object.setPrototypeOf(store, Object.prototype);
      const files = store.__files;
      store.getFileHandle = async (n) => ({
        name: n,
        getFile: async () => ({ text: async () => files[n] || '' }),
        createWritable: async () => ({ write: async () => { files[n] = 'written'; }, close: async () => {} }),
      });
      autoBackupRetryAt = 0;   // stand in for the minute going by
    });
    await page.waitForTimeout(1800);

    t.soft(!!(await marker(page)), 'once the share answers again, the snapshot is taken', await marker(page));
    t.soft((await handoffFiles(page)).some((f) => /^Post_Monitor_AutoBackup_/.test(f)),
      'and the file really is there this time', JSON.stringify(await handoffFiles(page)));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Switched off, or nothing to save ---------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})(); localStorage.setItem('jail_auto_backup','off');` },
    async (page) => {
      await linkFakeShare(page);
      await page.evaluate(SHIFT_IS_OVER);
      await page.waitForTimeout(1800);
      t.soft(await marker(page) === null, 'turned off means off', await marker(page));
      t.soft((await handoffFiles(page)).every((f) => !/AutoBackup/.test(f)),
        'and no file is written', JSON.stringify(await handoffFiles(page)));
    });

  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await page.evaluate(() => {
      const end = new Date(Date.now() - 2 * 60000);
      const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      document.getElementById('shiftEndInput').value = hhmm(end);
      log = []; currentRoster = [];
      deadline = Date.now() + 600000;
      startTicker();
    });
    await page.waitForTimeout(1800);
    t.soft(await marker(page) === null, 'an empty shift is not worth a snapshot', await marker(page));
  });
};
