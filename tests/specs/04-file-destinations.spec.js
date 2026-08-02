'use strict';
// Where things get saved on the share. Michael asked for this split explicitly:
//
//   Deputy APP (the linked folder)      the unit's own sheets -- floorboard, rec, movement
//   Completed Forms                     filled county PDFs and nothing else
//   Post Monitor Backup-Handoff Folder  the app's own files
//
// Getting this wrong is quiet: the file saves, it just isn't where anyone looks for it.

const { withApp, autoAnswer, FAKE_SHARE, linkFakeShare } = require('../lib');

exports.name = 'every saved file lands in the right folder';

exports.run = async (base, t) => {
  await withApp(base, { init: `(${FAKE_SHARE.toString()})(); ${autoAnswer('ok')}` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await page.evaluate(() => {
      document.getElementById('postInput').value = 'E5';
      document.getElementById('officerInput').value = 'Deputy Simms #1535';
      currentRoster = [{ id: 1, cell: '1A', name: 'TEST, INMATE', so: '2604517', tags: [] }];
      recRoundLog = { '1A': { name: 'TEST, INMATE', reason: 'Inmate Did Not Request Recreation Time', timeOut: 'X', timeIn: 'X' } };
      movementLog = [{ time: new Date().toISOString(), text: 'MOVED 1A to 2B' }];
    });

    const downloads = [];
    page.on('download', (d) => downloads.push(d.suggestedFilename()));

    for (const fn of ['exportRecSheetXLSX', 'exportFloorboardXLSX', 'exportMovementSheetDOCX']) {
      await page.evaluate((f) => window[f](), fn);
      await page.waitForTimeout(1800);
    }

    const where = await page.evaluate(() => ({
      root: Object.keys(window.__share.__files),
      completed: Object.keys(window.__share.__dirs['Completed Forms'].__files),
      handoff: Object.keys(window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files),
    }));

    t.soft(where.root.some((f) => /^Rec_Sheet_/.test(f)), 'rec sheet -> the linked folder', JSON.stringify(where.root));
    t.soft(where.root.some((f) => /^Floorboard_/.test(f)), 'floorboard -> the linked folder', JSON.stringify(where.root));
    t.soft(where.root.some((f) => /^Movement_Sheet_/.test(f)), 'movement sheet -> the linked folder', JSON.stringify(where.root));
    t.soft(where.completed.length === 0, 'the three sheets do NOT go to Completed Forms', JSON.stringify(where.completed));
    t.soft(downloads.length === 0, 'nothing falls back to a browser download when a folder is linked',
      JSON.stringify(downloads));

    // All three print from one panel, and are not left behind in the panels they used to
    // live in -- one place has to mean one place.
    const buttons = await page.evaluate(() => {
      const exporters = /exportRecSheetXLSX|exportFloorboardXLSX|exportMovementSheetDOCX/;
      const inPanel = (id) => Array.from(document.querySelectorAll('#' + id + ' button'))
        .filter((b) => exporters.test(b.getAttribute('onclick') || '')).length;
      return { paperwork: inPanel('paperworkContent'), rec: inPanel('recContent'), roster: inPanel('rosterContent') };
    });
    t.soft(buttons.paperwork === 3, 'all three print buttons are in End of Shift Paperwork',
      `found ${buttons.paperwork}`);
    t.soft(buttons.rec === 0, 'no export button left in the floor tracker');
    t.soft(buttons.roster === 0, 'no export button left in the roster');

    t.soft(pageErrors.length === 0, 'no page errors while saving', pageErrors[0]);
  });
};
