'use strict';
const { withApp } = require('../lib');
exports.name = 'inmate history preserves stays and counts only recorded recreation';
exports.run = async (base, t) => {
  await withApp(base, {}, async (page, errors) => {
    await page.clock.setFixedTime(new Date('2026-09-25T16:00:00Z'));
    await page.evaluate(() => {
      appAlert = async () => {}; appConfirm = async () => true;
      currentRoster = [
        { name: "O'BRIEN, SAM", id: 'N/A', cell: '1A', tags: [] },
        { name: "O'BRIEN, SAM", id: 'N/A', cell: '2A', tags: [] }
      ]; saveRosterData(); filterRoster();
    });
    const ids = await page.evaluate(() => currentRoster.map(r => r.historyStayId));
    t.ok(ids[0] && ids[1] && ids[0] !== ids[1], 'namesakes without SO numbers have separate stays');
    await page.evaluate(() => { sendToRec('1A', "O'BRIEN, SAM"); });
    await page.clock.setFixedTime(new Date('2026-09-25T17:00:00Z'));
    await page.evaluate(() => returnFromRec(0));
    let result = await page.evaluate(() => ihTotals(inmateHistory.events.filter(e => e.stay === currentRoster[0].historyStayId), ...ihRange(7)));
    t.eq(result.minutes, 60, 'one completed hour counts sixty minutes');
    await page.evaluate(() => {
      appPrompt = async () => fmtHHMM(new Date(Date.now() - 15 * 60000));
      return editRecEndTime('1A');
    });
    result = await page.evaluate(() => ihTotals(inmateHistory.events.filter(e => e.stay === currentRoster[0].historyStayId), ...ihRange(7)));
    t.eq(result.minutes, 45, 'correcting the return changes the total, not a second session');
    t.eq(result.sessions, 1, 'a correction does not duplicate a session');
    t.ok(await page.evaluate(() => inmateHistory.events.some(e => e.kind === 'correction' && e.text.includes('previous record'))), 'previous times remain in history');
    await page.evaluate(() => { recRoundLog = {}; saveRecRoundLog(); sendToRec('1A', "O'BRIEN, SAM"); });
    await page.clock.setFixedTime(new Date('2026-09-25T17:30:00Z'));
    await page.evaluate(() => returnFromRec(0));
    result = await page.evaluate(() => ihTotals(inmateHistory.events.filter(e => e.stay === currentRoster[0].historyStayId), ...ihRange(7)));
    t.eq(result.minutes, 75, 'a second sheet and session retain the first forty-five minutes');
    await page.evaluate(() => undoRecActionFromRoster('1A'));
    result = await page.evaluate(() => ihTotals(inmateHistory.events.filter(e => e.stay === currentRoster[0].historyStayId), ...ihRange(7)));
    t.eq(result.minutes, 45, 'undo excludes the mistaken session from totals');
    t.ok(await page.evaluate(() => inmateHistory.events.some(e => e.void)), 'the undone record is visibly marked, not silently erased');
    await page.evaluate(() => logRecReasonForInmate('2A', "O'BRIEN, SAM", 'Refused'));
    result = await page.evaluate(() => ihTotals(inmateHistory.events.filter(e => e.stay === currentRoster[1].historyStayId), ...ihRange(7)));
    t.eq(result.reasons, 1, 'refusals are counted separately'); t.eq(result.sessions, 0, 'refusal is not a completed session');
    await page.evaluate(() => {
      currentRoster[0].cell = '3A'; currentRoster[0].id = '1234567'; saveRosterData();
      currentRoster = currentRoster.map(r => ({ cell: r.cell, name: r.name, id: r.id, tags: r.tags })); saveRosterData();
    });
    t.eq(await page.evaluate(() => currentRoster[0].historyStayId), ids[0], 'cell and SO edits and an unambiguous reimport keep the same stay');
    await page.evaluate(() => { currentRoster.splice(0, 1); saveRosterData(); currentRoster.push({ cell: '3A', name: "O'BRIEN, SAM", id: '1234567', tags: [] }); saveRosterData(); });
    t.ok(await page.evaluate(old => {
      return inmateHistory.stays.find(s => s.id === old).closed && currentRoster[1].historyStayId !== old;
    }, ids[0]), 'release preserves old history; readmission starts a separate stay');
    await page.reload();
    t.ok(await page.evaluate(old => inmateHistory.events.some(e => e.stay === old && e.end), ids[0]), 'history survives reopening after release');
    await page.evaluate(() => { openInmateHistory(1); });
    t.ok((await page.locator('#ihTotals').textContent()).includes('No completed sessions recorded'), 'new stay says no record, not zero recreation');
    await page.evaluate(() => { document.getElementById('ihPerson').value = inmateHistory.stays.find(s => s.closed && s.so === '1234567').id; ihRender(); });
    t.ok((await page.locator('#ihTotals').textContent()).includes('45 minutes'), 'off-roster history is searchable');
    t.ok((await page.locator('#ihEntries').textContent()).includes('UNDONE'), 'undo status is visible in history');
    t.eq(errors.length, 0, 'history flow has no page errors');
  });

  await withApp(base, {}, async (page) => {
    await page.evaluate(() => {
      currentRoster = [{ cell: '1A', name: 'DOE, JOHN', id: '1234567', tags: [] }]; saveRosterData();
      const r = currentRoster[0];
      const a = new Date(); a.setDate(a.getDate()-120);
      ihEvent(r, 'rec', 'Archived session', a.getTime(), { start: a.getTime(), end: a.getTime()+3600000 }); ihSave();
      window.__beforeArchive = JSON.parse(JSON.stringify(inmateHistory));
      appAlert = async m => { window.__message = m; }; appConfirm = async () => true;
      window.__archiveFiles = {};
      const dir = { name: 'Post Monitor Backup-Handoff Folder', queryPermission: async () => 'granted', getFileHandle: async n => ({
        createWritable: async () => ({ write: async text => { window.__archiveFiles[n] = text; }, close: async () => {}, abort: async () => {} }),
        getFile: async () => ({ text: async () => window.__archiveFiles[n] })
      }) };
      handoffDirHandle = dir; outDirHandle = dir;
    });
    await page.evaluate(() => ihArchiveOlder());
    t.eq(await page.evaluate(() => Object.keys(window.__archiveFiles).length), 1, 'older history saved as a monthly file');
    t.ok(await page.evaluate(() => !inmateHistory.events.some(e => e.text === 'Archived session')), 'only verified entries leave live storage');
    await page.evaluate(async () => {
      const text = Object.values(window.__archiveFiles)[0];
      await ihLoadArchive({ files: [{ name: 'archive.json', text: async () => text }], value: '' });
      await ihLoadArchive({ files: [{ name: 'archive.json', text: async () => text }], value: '' });
    });
    t.eq(await page.evaluate(() => ihData().events.filter(e => e.text === 'Archived session').length), 1, 'loading the same archive twice does not double count');
    t.ok(await page.evaluate(() => !inmateHistory.events.some(e => e.text === 'Archived session')), 'archive viewing does not alter live storage');
    await page.evaluate(async () => {
      inmateHistory = window.__beforeArchive;
      outDirHandle.getFileHandle = async () => { throw new Error('network down'); };
      await ihArchiveOlder();
    });
    t.ok(await page.evaluate(() => inmateHistory.events.some(e => e.text === 'Archived session')), 'network failure keeps unarchived history');
    await page.evaluate(() => {
      const incoming = JSON.parse(JSON.stringify(inmateHistory));
      incoming.events[0].updated += 100; incoming.events[0].text = 'Correction from backup';
      window.__merged = ihMerged(inmateHistory, incoming);
    });
    t.eq(await page.evaluate(() => window.__merged.events.length), await page.evaluate(() => inmateHistory.events.length), 'history merge deduplicates stable event IDs');
    t.eq(await page.evaluate(() => window.__merged.events[0].text), 'Correction from backup', 'newer corrections win when merging');
  });
  await withApp(base, { init: "localStorage.setItem('jail_inmate_history_v1','{broken');" }, async (page, errors) => {
    t.eq(await page.evaluate(() => localStorage.getItem('jail_inmate_history_v1')), '{broken', 'damaged history is preserved, never overwritten');
    t.ok(await page.evaluate(() => !document.getElementById('ihWarning').hidden), 'history failure is visibly reported');
    t.eq(errors.length, 0, 'damaged history cannot break the post timer');
  });
};
