'use strict';
// Menus refer to the displayed inmate, not a roster index; closed cells and pending returns
// must keep their safeguards when reached from the board.
const {withApp}=require('../lib');
const INIT=`localStorage.setItem('jail_inventory_done','skip');localStorage.setItem('jail_bodycam_reminder','off');
localStorage.setItem('jail_universal_roster',JSON.stringify([{id:'0100001',cell:'1A',name:'ALPHA, ANDREW',tags:[]},{id:'0100002',cell:'1B',name:'BRAVO, BEN',tags:[]}]));`;
const setup=async(page)=>{
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('loadingOverlay')).display==='none');
  await page.evaluate(()=>{appAlert=async(m)=>{window.__said=m;};appConfirm=async()=>false;toggleUnitBoard(true);});
};
const open=async(page,cell)=>{await page.click(`[data-board-cell="${cell}"]`);await page.waitForSelector('.board-choices');};
const choose=async(page,action)=>{await page.click(`[data-board-action="${action}"]`);await page.waitForFunction(()=>!boardActionBusy);};
exports.name='board actions refuse stale identities, occupied cells and unsafe destinations';
exports.run=async(base,t)=>{
  await withApp(base,{init:INIT},async(page,errors)=>{
    await setup(page);await open(page,'1A');
    await page.evaluate(()=>{currentRoster[0]={id:'0100099',cell:'1A',name:'CHARLIE, CARL',tags:[]};saveRosterData();});
    await choose(page,'rec');
    t.eq(await page.evaluate(()=>activeRec.length),0,'a roster replacement cannot send the new occupant to rec');
    t.ok(/changed/.test(await page.evaluate(()=>__said)),'the deputy is told the inmate changed');
    await open(page,'1C');
    await page.evaluate(()=>{currentRoster.push({id:'0100003',cell:'1C',name:'DELTA, DAN',tags:[]});saveRosterData();});
    await choose(page,'dirty');
    t.ok(!await page.evaluate(()=>offlineCells.some(c=>c.cell==='1C')),'an occupied cell cannot be marked dirty by a stale menu');
    await page.evaluate(()=>{appPrompt=async(m)=>{
      if(/last, first name/.test(m))return 'ECHO, ED';
      offlineCells.push({cell:'1D',status:'MAINTENANCE'});saveOfflineCells();return '0100004';
    };});
    await open(page,'1D');await choose(page,'admit');
    t.ok(!await page.evaluate(()=>currentRoster.some(r=>r.name==='ECHO, ED')),'a cell closed during admission cannot be filled');
    await page.evaluate(()=>{appPrompt=async()=>{
      currentRoster.push({id:'0100005',cell:'1E',name:'FOXTROT, FRANK',tags:[]});saveRosterData();return 'WO-1';
    };});
    await open(page,'1E');await choose(page,'maintenance');
    t.ok(!await page.evaluate(()=>offlineCells.some(c=>c.cell==='1E'&&c.status==='MAINTENANCE')),'an inmate arriving during the work-order question cannot have the cell closed underneath them');
    t.ok(!await page.evaluate(()=>log.some(e=>/CELL STATUS: 1E/.test(e.text||''))),'a rejected closure is not logged as completed');
    t.eq(errors.length,0,'no stale-menu errors',errors.join('|'));
  });
  await withApp(base,{init:INIT},async(page,errors)=>{
    await setup(page);
    await page.evaluate(()=>{
      recLoss['1A']={name:'ALPHA, ANDREW',days:2,startMs:midnightOf(Date.now()),charge:'Test'};
      saveRecLoss();
      offlineCells=[{cell:'2A',status:'CLEANING'}];saveOfflineCells();
      appPrompt=async()=> '2A';
    });
    await open(page,'1A');await choose(page,'rec');
    t.eq(await page.evaluate(()=>activeRec.length),0,'the existing loss-of-rec check can decline a board send');
    await open(page,'1B');await choose(page,'move');
    t.eq(await page.evaluate(()=>currentRoster.find(r=>r.name==='BRAVO, BEN').cell),'1B','a cell move cannot use a dirty destination');
    await page.evaluate(()=>{lockdowns['1B']={name:'BRAVO, BEN',reason:'Test',sinceMs:Date.now()};saveLockdowns();});
    await open(page,'1B');
    t.eq(await page.locator('[data-board-action="rec"]').count(),0,'a locked-down inmate is not offered recreation');
    t.eq(await page.locator('[data-board-action="lift"]').count(),1,'the menu offers lifting the lockdown');
    await choose(page,'lift');
    t.ok(await page.evaluate(()=>!!lockdowns['1B']),'declining keeps the lockdown');
    await page.evaluate(()=>{appConfirm=async()=>true;});
    await open(page,'1B');await choose(page,'lift');
    t.ok(!await page.evaluate(()=>lockdowns['1B']),'lifting clears the existing order');
    // An unrelated return during the tablet question can reorder the rec list.
    await page.evaluate(()=>{
      activeRec=[{cell:'1A',name:'ALPHA, ANDREW',startTime:Date.now()},
        {cell:'1B',name:'BRAVO, BEN',startTime:Date.now(),tablet:true}];
      recRoundLog['1B']={name:'BRAVO, BEN',timeOut:'1000',timeIn:''};
      appConfirm=async()=>{activeRec.shift();return true;};
    });
    await open(page,'1B');await choose(page,'secure');
    t.eq(await page.evaluate(()=>activeRec.length),0,'a reordered rec list still secures the selected inmate');
    t.ok(await page.evaluate(()=>!!recRoundLog['1B'].timeIn),'the selected return still reaches the rec sheet');
    await page.evaluate(()=>{
      activeRec=[{cell:'1A',name:'ALPHA, ANDREW',startTime:Date.now()},
        {cell:'1B',name:'BRAVO, BEN',startTime:Date.now()}];
      recRoundLog['1B']={name:'BRAVO, BEN',timeOut:'1000',timeIn:''};
      appSelect=async()=>{activeRec.shift();return LOCKDOWN_REASONS[0];};
    });
    await open(page,'1B');await choose(page,'lock');
    t.eq(await page.evaluate(()=>activeRec.length),0,'ending rec early also follows the selected entry after a list reorder');
    t.ok(await page.evaluate(()=>lockdowns['1B'].name==='BRAVO, BEN'&&!!recRoundLog['1B'].timeIn),'the lockdown and rec sheet identify the selected inmate');
    t.eq(errors.length,0,'no guard errors',errors.join('|'));
  });
};
