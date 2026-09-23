'use strict';
// The log lines are the deliverable -- they get hand-copied into the paper log book, so their
// wording is not cosmetic. This walks a standard E5 day and checks each line reads the way the
// unit's procedure says it should.

const { withApp, autoAnswer, answerBodyCam } = require('../lib');

exports.name = 'a standard shift reads correctly in the log';

exports.run = async (base, t) => {
  // answerBodyCam: every round now starts with the full-screen body camera stop, answered before
  // the round button is pressed again (spec 56).
  await withApp(base, { init: autoAnswer('cancel') + answerBodyCam }, async (page, pageErrors) => {
    await page.evaluate(() => {
      localStorage.setItem('jail_inventory_done', 'skip');
      document.getElementById('officerInput').value = 'Dep. Smith #402';
      document.getElementById('postInput').value = 'E5';
      document.getElementById('shiftStartInput').value = '07:00';
      const e = new Date(Date.now() + 8 * 3600000);
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
      currentRoster = ['1A','1B','1C','2A','2B','2C','3A','3B','3C','4A'].map((c, i) =>
        ({ id: i + 1, cell: c, name: 'INMATE ' + c, so: '260' + i, tags: [] }));
      activeEscorts = [];
      log = [];
    });

    const events = () => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));
    const last = async () => (await events()).slice(-1)[0] || '';
    const trayBtn = () => page.evaluate(() => document.getElementById('btnTrays').textContent.trim());

    // Start of shift
    await page.evaluate(() => {
      openShiftStart({ skipFolderGate: true });
      document.getElementById('soShift').value = 'A';
      document.getElementById('soLastRound').value = '06:30';
      const cb = Array.from(document.querySelectorAll('#soSups input'))
        .find((c) => /Sgt\./.test(c.getAttribute('data-sup')));
      if (cb) cb.checked = true;
      submitShiftStart();
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      closePostInventory(); setShiftStartupStage('');
      // Picking A shift in the guided start writes A shift's own window over the end time set
      // above -- 07:00 to 15:00. So from about one o'clock onwards this walk-through began with
      // its last round already due, and every line after that read FINAL COUNT instead of the
      // one under test. It passed all morning and failed all afternoon, which is the worst kind
      // of spec. The wording is what is being checked here, not the clock, so give the shift
      // room whatever time of day the suite is run at. The final round is forced deliberately
      // further down by moving the end to forty minutes out.
      const e = new Date(Date.now() + 7 * 3600000);
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
    });
    const opening = (await events())[0] || '';
    t.soft(/^ACO ON SHIFT /.test(opening), 'opening line names the shift', opening);
    t.soft(/BEGINNING COUNT: 10\./.test(opening), 'opening line carries the beginning count', opening);
    t.soft(/SUPERVISORS ON DUTY: Sgt\./.test(opening), 'opening line lists the supervisors', opening);
    t.soft(await page.evaluate(() => shiftStartRosterCount === 10),
      'the beginning count is captured for the inventory form');

    // Beginning count is the first guided round, not a separate activity button.
    await page.evaluate(() => setShiftStartupStage('headcount'));
    await page.click('#masterBtn'); await page.waitForTimeout(200);
    await page.click('#masterBtn'); await page.waitForTimeout(300);
    t.soft(/^BEGINNING COUNT COMPLETED -- PHYSICAL HEAD COUNT, 10 INMATES$/.test(await last()),
      'first round logs the beginning physical count with the number', await last());
    await page.click('#imacsCountOverlay button'); await page.waitForTimeout(150);
    // Meds
    await page.click('#btnNurse'); await page.waitForTimeout(200);
    await page.click('#btnNurse'); await page.waitForTimeout(300);
    // Finishing the pass asks who refused before it lets go of the screen. Nobody did here --
    // that is its own log line, checked in spec 53; what this spec is reading is the wording of
    // the pass itself, which sits under it.
    await page.click('#medRefusalOverlay .cs-actions button'); await page.waitForTimeout(200);
    t.soft((await last()) === 'MED PASS -- NO REFUSALS',
      'and the refusal question is answered on the log either way', await last());
    const medLine = await page.evaluate(() =>
      log.filter((e) => e.type === 'event').map((e) => e.text).slice(-2)[0]);
    t.soft(medLine === 'MED PASS COMPLETED', 'med pass closes plainly', medLine);

    // Tray pass -- floor cards, second head count, then the trays coming back
    await page.click('#btnTrays'); await page.waitForTimeout(250);
    await page.click('#btnTrays'); await page.waitForTimeout(350);
    t.soft((await last()) === 'TRAY PASS COMPLETED WITH FLOOR CARDS -- SECOND PHYSICAL HEAD COUNT',
      'tray pass names the floor cards and the second head count', await last());
    t.soft(/Trays & Trash In/i.test(await trayBtn()),
      'the tray button waits for the trays to come back', await trayBtn());
    await page.click('#btnTrays'); await page.waitForTimeout(350);
    t.soft((await last()) === 'TRAYS AND TRASH COLLECTED FROM THE UNIT',
      'the third press logs the trays and trash', await last());
    t.soft(/🍱 Trays/.test(await trayBtn()), 'the tray button resets after that');
    t.soft(await page.evaluate(() => !isOnRound), 'collecting the trays does not open a round');

    // Cleaning supplies offered, nobody wanted any
    await page.evaluate(() => { openCleanOut(); logCleanOffered(); });
    await page.waitForTimeout(300);
    t.soft((await last()) === 'CLEANING SUPPLIES OFFERED TO ALL CELLS -- NONE REQUESTED',
      'an offer nobody took still goes in the book', await last());

    // The last scheduled round is the final count, with two off the unit.
    await page.evaluate(() => {
      activeEscorts = [{ id: 1, cell: '1A', name: 'INMATE 1A', destination: 'Court' },
                       { id: 2, cell: '2B', name: 'INMATE 2B', destination: 'Hospital' }];
      const e = new Date(Date.now() + 40 * 60000);
      document.getElementById('shiftEndInput').value =
        String(e.getHours()).padStart(2, '0') + ':' + String(e.getMinutes()).padStart(2, '0');
      deadline = Date.now() - 1000;
    });
    await page.click('#masterBtn'); await page.waitForTimeout(200);
    await page.click('#masterBtn'); await page.waitForTimeout(300);
    t.soft(/^FINAL COUNT COMPLETED -- PHYSICAL HEAD COUNT, 10 ON THE ROSTER, 2 OUT OF THE UNIT, 8 PRESENT$/
      .test(await last()), 'the last scheduled round logs the final count and splits present from out', await last());
    t.soft(await page.evaluate(() => shiftStartupStage() === 'imacs-final' &&
      /Final Count/.test(document.getElementById('imacsCountTitle').textContent)),
      'the final count stops for its own IMACS clearance');
    await page.click('#imacsCountOverlay button'); await page.waitForTimeout(150);
    t.soft(pageErrors.length === 0, 'no page errors across the whole shift', pageErrors[0]);
  });
};
