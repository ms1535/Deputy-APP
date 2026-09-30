'use strict';
// A report already saved for tomorrow must be rechecked after midnight even if no file changed.
const {withApp,FAKE_SHARE,linkFakeShare}=require('../lib');
exports.name='automatic visit checks reconsider unchanged reports on the new day';
exports.run=async(base,t)=>{
  await withApp(base,{init:`localStorage.setItem('jail_inventory_done','skip');localStorage.setItem('jail_bodycam_reminder','off');(${FAKE_SHARE.toString()})();`},async(page,errors)=>{
    await page.clock.setFixedTime(new Date('2026-09-30T23:50:00'));
    await page.evaluate(async()=>{
      appAlert=async()=>{};
      currentRoster=[{id:'0200700',cell:'3A',name:'ADAMS, AL',tags:[]}];saveRosterData();
      ensurePdfLib();const doc=await PDFLib.PDFDocument.create();const p=doc.addPage([612,792]);
      const font=await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      p.drawText('Visitation Activity Report',{x:20,y:760,size:10,font});
      p.drawText('Confirmation #: 500001 Status: Confirmed 0200700 Adams, Al 10/01/2026 09:00-09:20 AM JK-2-E5-03-A',{x:20,y:730,size:8,font});
      const file=new File([await doc.save()],'Visits.pdf',{type:'application/pdf',lastModified:Date.now()});
      window.__share.__dirs['Housing - Diet - Visits']={name:'Housing - Diet - Visits',kind:'directory',entries:async function*(){yield ['Visits.pdf',{kind:'file',getFile:async()=>file}];}};
    });
    await linkFakeShare(page);
    await page.waitForTimeout(800);
    await page.evaluate(()=>checkVisitFolder({quiet:true}));
    t.eq(await page.evaluate(()=>visits.length),0,'tomorrow is not imported before midnight');
    await page.clock.setFixedTime(new Date('2026-10-01T00:10:00'));
    await page.evaluate(()=>checkVisitFolder({quiet:true}));
    t.eq(await page.evaluate(()=>visits.map(v=>v.conf).join(',')),'500001','the automatic check imports the unchanged report after midnight');
    await page.evaluate(()=>checkVisitFolder({quiet:true}));
    t.eq(await page.evaluate(()=>visits.length),1,'checking again does not duplicate the visit');
    t.eq(errors.length,0,'no page errors',errors.join('|'));
  });
};
