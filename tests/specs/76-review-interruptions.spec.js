'use strict';
// September 30 walkthrough: draft refusals must survive a refreshed roster and a reload;
// correcting a tray round must retain its activities and its earlier pickup countdown.
const { withApp } = require('../lib');
const INIT = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster',JSON.stringify([
    {id:'0100001',cell:'1A',name:'ALPHA, ANDREW',tags:[]},
    {id:'0100002',cell:'1B',name:'BRAVO, BEN',tags:[]}]));`;
const REFRESH = 'Cell: Last Name: First Name: MI: Booking #: SO #: Current Loc: Bin#: Custody Level:\n'
  + '01-B BRAVO BEN W 0039195 20260727047 FEL IN-CELL 0564 3-High\n'
  + '02-A CHARLIE MARCUS D 0192847 20260726011 FEL IN-CELL 0684 4-Medium';
exports.name = 'refusal drafts keep the displayed inmates and tray corrections keep the pickup countdown';
exports.run = async (base, t) => {
  await withApp(base, {init:INIT}, async (page, errors) => {
    await page.evaluate(() => {
      lastRoundCompleteTime=new Date(Date.now()-20*60000);deadline=Date.now()+30*60000;saveState();
      handleToggle('MEDS');
    });
    await page.evaluate(() => { handleToggle('MEDS'); });
    await page.waitForSelector('#medRefusalOverlay.open');
    await page.locator('#medRefusalList input[value="1"]').check();
    await page.evaluate(text => processPastedRoster({quiet:true,text}),REFRESH);
    t.ok(/BRAVO, BEN/.test(await page.locator('#medRefusalList input:checked').locator('..').textContent()),
      'the selected row still identifies the inmate shown when the checklist opened');
    await page.evaluate(() => finishMedRefusalPicker(true));
    await page.waitForTimeout(50);
    let text=await page.evaluate(() => log.filter(e=>/MEDICATION REFUSAL/.test(e.text||'')).map(e=>e.text).join('|'));
    t.ok(/1B BRAVO, BEN/.test(text) && !/CHARLIE/.test(text),'refreshing the roster cannot record somebody else',text);
    t.eq(await page.evaluate(()=>localStorage.getItem('jail_med_refusals_pending')),null,'recording clears the saved draft');
    t.eq(errors.length,0,'no page errors',errors.join('|'));
  });
  await withApp(base, {init:INIT}, async (page, errors) => {
    await page.evaluate(() => { handleToggle('MEDS'); });
    await page.evaluate(() => { handleToggle('MEDS'); });
    await page.waitForSelector('#medRefusalOverlay.open');
    await page.locator('#medRefusalList input[value="1"]').check();
    await page.reload();
    await page.waitForSelector('#medRefusalOverlay.open');
    t.eq(await page.locator('#medRefusalList input:checked').count(),1,'the selected refusal survives a reload');
    t.ok(/BRAVO, BEN/.test(await page.locator('#medRefusalList input:checked').locator('..').textContent()),'the selected person survives too');
    // A new saved roster does not reinterpret the reopened checklist either.
    await page.evaluate(text=>processPastedRoster({quiet:true,text}),REFRESH);
    await page.locator('#medRefusalSave').click();
    await page.waitForTimeout(50);
    const text=await page.evaluate(()=>log.filter(e=>/MEDICATION REFUSAL/.test(e.text||'')).map(e=>e.text).join('|'));
    t.ok(/1B BRAVO, BEN.*checklist reopened/.test(text)&&!/CHARLIE/.test(text),'the reopened draft records its original inmate',text);
    t.eq(errors.length,0,'no errors after reload',errors.join('|'));
  });
  await withApp(base,{init:INIT+`localStorage.setItem('jail_med_refusals_pending','2026-09-30T10:00:00.000Z');`},async(page)=>{
    await page.waitForSelector('#medRefusalOverlay.open');
    t.eq(await page.locator('#medRefusalList input').count(),2,'an older pending checklist still reopens');
    await page.evaluate(()=>finishMedRefusalPicker(false));
    await page.waitForTimeout(50);
    t.eq(await page.evaluate(()=>localStorage.getItem('jail_med_refusals_pending')),null,'No Refusals clears an older pending checklist');
  });
  await withApp(base,{init:INIT},async(page,errors)=>{
    const r=await page.evaluate(async()=>{
      appConfirm=async()=>true;appAlert=async()=>{};intervalMinutes=52;
      const fmt=d=>String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
      document.getElementById('shiftEndInput').value=fmt(new Date(Date.now()+10*3600000));
      await handleToggle('TRAYS');roundStartTime=new Date(Date.now()-5*60000);
      log.find(e=>e.type==='start').time=roundStartTime;
      await handleToggle('TRAYS');tick();
      const last=log.filter(e=>e.type==='complete').at(-1);
      last.hadMeds=true;last.hadCount=true;
      const before=Math.round((deadline-Date.now())/60000);
      document.getElementById('manualStartTimeInput').value=fmt(roundStartTime);
      document.getElementById('manualTimeInput').value=fmt(new Date(new Date(last.time).getTime()-60000));
      await submitManualRound();tick();
      const entry=log.filter(e=>e.type==='complete').at(-1);
      return {before,entry,minutes:Math.round((deadline-new Date(entry.time).getTime())/60000),
        note:document.getElementById('clockSub').textContent,rounds:log.filter(e=>e.type==='complete').length};
    });
    t.eq(r.before,42,'the tray pass initially shortens the countdown');
    t.eq(r.rounds,1,'correcting changes the existing round');
    t.ok(r.entry.hadTrays&&r.entry.hadMeds&&r.entry.hadCount,'correcting preserves all activities');
    t.eq(r.minutes,42,'correcting keeps the pickup countdown ten minutes shorter');
    t.ok(/trays & trash next/.test(r.note),'the corrected countdown still explains the pickup');
    t.eq(errors.length,0,'no correction errors',errors.join('|'));
  });
};
