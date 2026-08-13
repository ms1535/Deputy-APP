'use strict';
// The controls should live where the event happens: off-unit movement beside the round button,
// repairs under one choice and one tracker, a persistent haircut list, and an early lockdown
// on the inmate who is currently out for rec.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

exports.name = 'movement, repairs, and lockdown where the deputy needs them';

exports.run = async (base, t) => {
  // ---- the unit folder is the first gate, and the selected company leads the list -------
  await withApp(base, {}, async (page) => {
    await page.click('#masterBtn');
    await page.waitForTimeout(250);
    const blocked = await page.evaluate(() => ({
      shift: document.getElementById('shiftOpenOverlay').classList.contains('open'),
      modal: document.getElementById('modalOverlay').classList.contains('open'),
      text: document.getElementById('modalMessage').textContent,
    }));
    t.soft(!blocked.shift && blocked.modal, 'Start Your Shift stops before setup when no folder can be linked');
    t.soft(/folder|required|Microsoft Edge/i.test(blocked.text), 'the stop says what has to be fixed', blocked.text);
  });

  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await page.click('#masterBtn');
    await page.waitForTimeout(200);
    t.soft(await page.evaluate(() => document.getElementById('shiftOpenOverlay').classList.contains('open')),
      'a live Deputy APP folder allows shift setup to open');

    const order = await page.evaluate(() => {
      const aBox = Array.from(document.querySelectorAll('#soSups input'))
        .find(cb => /Amber Reed/.test(cb.getAttribute('data-sup')));
      aBox.checked = true;
      document.getElementById('soShift').value = 'B';
      changeShiftStartChoice();
      return {
        first: document.querySelector('#soSups > div').textContent.trim(),
        kept: Array.from(document.querySelectorAll('#soSups input:checked'))
          .some(cb => /Amber Reed/.test(cb.getAttribute('data-sup'))),
      };
    });
    t.soft(/B COMPANY/.test(order.first), 'choosing BCO moves B Company supervisors to the top', order.first);
    t.soft(order.kept, 'changing the shift does not erase a supervisor already checked');
  });

  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    const layout = await page.evaluate(() => ({
      escortParent: document.getElementById('btnEscort').parentElement.className,
      manualParent: document.getElementById('manualEntryToggle').parentElement.className,
      manualAfterRound: document.getElementById('masterBtn').nextElementSibling.id === 'manualEntryToggle',
      formAfterManual: document.getElementById('manualEntryToggle').nextElementSibling.id === 'manualEntryForm',
      escortText: document.getElementById('btnEscort').textContent.trim(),
      repairText: document.getElementById('btnRepairs').textContent.trim(),
      oldArchibus: !!document.getElementById('btnArchibus'),
      oldViapath: !!document.getElementById('btnViapath'),
      oldLockdown: !!document.getElementById('btnLockdown'),
    }));
    t.soft(/sticky-controls/.test(layout.escortParent), 'off-unit movement sits with the round control', layout.escortParent);
    t.soft(/sticky-controls/.test(layout.manualParent) && layout.manualAfterRound && layout.formAfterManual,
      'the away-from-desk round control and its form sit directly under the main round button', JSON.stringify(layout));
    t.soft(/Inmate Off Unit/.test(layout.escortText), 'the prominent movement button says what it does', layout.escortText);
    t.soft(/Repairs/.test(layout.repairText), 'one Repairs button replaces the two repair entry points');
    t.soft(!layout.oldArchibus && !layout.oldViapath, 'separate quick-action repair buttons are gone');
    t.soft(!layout.oldLockdown, 'the detached global lockdown button is gone');

    const trackerLayout = await page.evaluate(() => ({
      repairBoxes: Array.from(document.querySelectorAll('.accordion-content'))
        .filter(x => x.querySelector('#viapathList') || x.querySelector('#archibusList')).length,
      shared: document.getElementById('viapathList').parentElement === document.getElementById('archibusList').parentElement,
      oldPhonePanel: !!document.getElementById('viapathContent'),
      oldArchibusPanel: !!document.getElementById('archibusContent'),
      haircut: !!document.getElementById('haircutContent'),
      haircutTucked: document.getElementById('haircutContent').closest('.accordion-box').classList.contains('drawer-item'),
      dietsTucked: document.getElementById('dietContent').closest('.accordion-box').classList.contains('drawer-item'),
      countButton: !!document.getElementById('btnCount'),
    }));
    t.eq(trackerLayout.repairBoxes, 1, 'phone/video and Archibus trackers use one accordion');
    t.soft(trackerLayout.shared && !trackerLayout.oldPhonePanel && !trackerLayout.oldArchibusPanel,
      'the two old repair accordions no longer take separate screen space');
    t.soft(trackerLayout.haircut, 'the haircut list has its own compact accordion');
    t.soft(trackerLayout.haircutTucked && trackerLayout.dietsTucked,
      'haircuts and diets are tucked behind Other Sections');
    t.soft(!trackerLayout.countButton, 'there is no separate Count button to remember');

    await page.click('#btnRepairs');
    const repairChoice = await page.evaluate(() => ({
      open: document.getElementById('repairsOverlay').classList.contains('open'),
      text: document.getElementById('repairsOverlay').textContent.replace(/\s+/g, ' ').trim(),
    }));
    t.soft(repairChoice.open, 'Repairs opens one chooser');
    t.soft(/Phone \/ Video Screen/.test(repairChoice.text) && /Building \/ Cell \/ Equipment/.test(repairChoice.text),
      'the chooser clearly separates Viapath from Archibus', repairChoice.text);
    t.soft(/Open Archibus.*submit there.*record/i.test(repairChoice.text),
      'the Archibus choice says the county site comes first', repairChoice.text);

    const routed = await page.evaluate(() => {
      const called = [];
      handleViapathClick = async () => called.push('viapath');
      handleArchibusClick = async () => called.push('archibus');
      chooseRepair('viapath');
      openRepairs();
      chooseRepair('archibus');
      return called;
    });
    t.eq(routed.join('|'), 'viapath|archibus', 'each repair choice reaches its existing workflow');

    const haircut = await page.evaluate(async () => {
      currentRoster = [
        { id:'2602', cell:'2B', name:'BRAVO, BEN', tags:[] },
        { id:'2601', cell:'1A', name:'ALPHA, ANDREW', tags:[] },
      ];
      renderHaircuts();
      document.getElementById('haircutDay').value = 'Wednesday';
      saveHaircutDay();
      document.getElementById('haircutInmate').value = '1';
      await addHaircutInmate();
      let printed = false;
      window.print = () => { printed = true; };
      await printHaircutList();
      return {
        day: localStorage.getItem('jail_haircut_day'),
        saved: JSON.parse(localStorage.getItem('jail_haircut_list') || '[]'),
        count: document.getElementById('haircutCount').textContent,
        paper: document.getElementById('printSheet').textContent.replace(/\s+/g, ' ').trim(),
        printed,
      };
    });
    t.eq(haircut.day, 'Wednesday', 'the housing unit haircut day stays saved');
    t.eq(haircut.saved.length, 1, 'an inmate request stays saved');
    t.eq(haircut.saved[0].name, 'ALPHA, ANDREW', 'the selected roster inmate is put on the list');
    t.soft(/1 WAITING/.test(haircut.count), 'the closed accordion shows how many are waiting', haircut.count);
    t.soft(haircut.printed && /Wednesday Haircut List/.test(haircut.paper) && /ALPHA, ANDREW/.test(haircut.paper),
      'the printable sheet names the day and every waiting inmate', haircut.paper);

    await page.evaluate(() => {
      currentRoster = [{ id:'2601', cell:'1A', name:'ALPHA, ANDREW', tags:[] }];
      activeRec = [{ cell:'1A', name:'ALPHA, ANDREW', startTime:Date.now() - 600000 }];
      recRoundLog = { '1A': { name:'ALPHA, ANDREW', reason:null, timeOut:'0900', timeIn:'' } };
      renderRecTracker();
    });
    const recText = await page.locator('#recListContainer').innerText();
    t.soft(/LOCK DOWN/.test(recText), 'an inmate out for rec has Lock Down on his own row', recText);

    const locked = await page.evaluate(async () => {
      appSelect = async () => 'Refused direct order';
      appAlert = async () => {};
      await lockDownFromRec(0);
      return {
        rec: activeRec.length,
        reason: lockdowns['1A'] && lockdowns['1A'].reason,
        events: log.filter(e => e.type === 'event').map(e => e.text),
        timeIn: recRoundLog['1A'] && recRoundLog['1A'].timeIn,
      };
    });
    t.eq(locked.rec, 0, 'locking him down ends the active rec row');
    t.eq(locked.reason, 'Refused direct order', 'the required reason stays with that inmate');
    t.soft(locked.events.some(x => /LOCKED DOWN EARLY: ALPHA, ANDREW \(1A\)/.test(x)),
      'the lockdown is written to the log');
    t.soft(locked.events.some(x => /REC TIME ENDED: ALPHA, ANDREW \(1A\)/.test(x)),
      'ending rec is written to the log too');
    t.soft(!!locked.timeIn, 'the rec sheet receives the return time');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
