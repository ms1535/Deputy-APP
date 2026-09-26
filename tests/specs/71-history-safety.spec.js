'use strict';
const { withApp } = require('../lib');
exports.name = 'history range boundaries, handoff continuity and archive failures';
exports.run = async (base, t) => {
  await withApp(base, {}, async (page, errors) => {
    const checks = await page.evaluate(async () => {
      currentRoster = [{ name: 'DOE, JOHN', cell: '1A', id: '1234567', tags: [] }]; saveRosterData();
      const id = currentRoster[0].historyStayId;
      const from = new Date(2026, 8, 25).getTime(), until = new Date(2026, 8, 26).getTime();
      const rec = (start,end) => ({ kind:'rec', start, end, at:start });
      const totals = ihTotals([rec(from-30*60000,from+30*60000),rec(from+15*60000,from+45*60000)],from,until);
      pushAsk('1A grievance form'); const request = asks[asks.length-1];
      currentRoster = []; saveRosterData();
      currentRoster = [{ name: 'DOE, JOHN', cell: '1A', id: '1234567', tags: [] }]; saveRosterData();
      await doneAsk(request.id);
      const completed = inmateHistory.events.find(e => e.text === 'Request completed: grievance form');
      const malformed = backupEntriesProblem([[IH_KEY,'{"version":1,"stays":[],"events":[{}]}']]);
      const before = JSON.stringify(inmateHistory);
      let rejected = false;
      try { mergeFromBackup({ [IH_KEY]: '{broken' }); } catch (_) { rejected = true; }
      return { minutes:totals.minutes, completedStay:completed && completed.stay, originalStay:id,
        malformed:!!malformed, rejected, intact:JSON.stringify(inmateHistory)===before,
        backup:!!buildBackupPayload().data[IH_KEY] };
    });
    t.eq(checks.minutes, 45, 'date clipping and overlapping sessions count clock time only once');
    t.eq(checks.completedStay, checks.originalStay, 'request completion belongs to its original released inmate stay');
    t.ok(checks.malformed, 'malformed history is rejected before backup restore');
    t.ok(checks.rejected && checks.intact, 'bad merge leaves existing history untouched');
    t.ok(checks.backup, 'normal backup includes history');
    const legacy = await page.evaluate(() => {
      const count = inmateHistory.events.length;
      mergeFromBackup({ jail_rec_round_log: JSON.stringify({ '1A': {name:'DOE, JOHN', timeOut:'0900', timeIn:'1000'} }),
        jail_movement_log: JSON.stringify([{name:'DOE, JOHN',cell:'1A',destination:'Court',timeOut:'0800',timeIn:'0900'}]) });
      saveRecRoundLog(); saveMovementLog();
      return inmateHistory.events.length === count;
    });
    t.ok(legacy, 'merging a legacy sheet never assigns its old cell-only work to a later stay');
    const olderHandoff = await page.evaluate(() => {
      const payload = buildBackupPayload(); delete payload.data[IH_KEY];
      payload.handoff = { post: postInput.value, savedAt: new Date().toISOString() };
      return payload;
    });
    await Promise.all([page.waitForEvent('load'), page.evaluate(payload => applyHandoffPayload(payload), olderHandoff)]);
    t.ok(await page.evaluate(id => inmateHistory.events.some(e => e.stay===id && e.text==='Request completed: grievance form'), checks.originalStay), 'handoff from an older build keeps this computer\'s history');
    t.eq(errors.length, 0, 'handoff and identity changes have no page errors');
  });
  await withApp(base, {}, async (page) => {
    const result = await page.evaluate(async () => {
      currentRoster = [{ name:'DOE, JOHN', cell:'1A', id:'1234567', tags:[] }]; saveRosterData();
      ihEvent(currentRoster[0], 'request', 'Old request', Date.now()-120*86400000); ihSave();
      appAlert = async () => {}; appConfirm = async () => true;
      const dir = { name:'History test folder', queryPermission:async ()=>'granted', getFileHandle:async () => ({
        createWritable:async () => ({write:async()=>{},close:async()=>{},abort:async()=>{}}),
        getFile:async()=>({text:async()=>'{truncated'})
      })};
      handoffDirHandle=dir;outDirHandle=dir;
      const before=JSON.stringify(inmateHistory);await ihArchiveOlder();
      const kept=before===JSON.stringify(inmateHistory);
      let written='';dir.getFileHandle=async()=>({
        createWritable:async()=>({write:async text=>{written=text;},close:async()=>{}}),
        getFile:async()=>({text:async()=>written})
      });
      const original=storageSet;storageSet=(key,val)=>key===IH_KEY?false:original(key,val);
      await ihArchiveOlder();storageSet=original;
      return {kept,quotaKept:before===JSON.stringify(inmateHistory)};
    });
    t.ok(result.kept, 'archive read-back mismatch keeps the live entries');
    t.ok(result.quotaKept, 'local storage failure during pruning keeps the live entries');
  });
  await withApp(base, { viewport:{width:390,height:800} }, async (page) => {
    const layout=await page.evaluate(()=>{
      currentRoster=[{name:"O'BRIEN, A VERY LONG NAME",cell:'1A',id:'1234567',tags:[]}];saveRosterData();filterRoster();
      toggleAccordion('rosterContent','rosterArrow');openInmateHistory(0);
      return {width:document.documentElement.scrollWidth,viewport:innerWidth,
        safe:!document.querySelector('#ihEntries script'),panel:!document.getElementById('ihPanel').hidden};
    });
    t.ok(layout.width<=layout.viewport, 'history does not create horizontal scrolling on a phone');
    t.ok(layout.safe&&layout.panel, 'history opens with apostrophes and long names');
  });
};
