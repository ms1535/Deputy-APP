'use strict';
// Three things a review found before the supervisors did, none of which announced itself on
// screen. What they have in common is that the app went on looking correct while quietly holding
// the wrong number, showing last quarter, or backing nothing up.
//
// 1. The days-off groups are shared by all three companies. Importing A Company's quarterly sheet
//    cleared every company's capacity, so B and C silently inherited A Company's cap.
// 2. A realignment finalized for a future date turned the daily lineup over on the day, and left
//    every setup screen showing the group the deputy used to be in -- for good.
// 3. The folder backup only ran after the shared master had been written. On the days the master
//    could not be reached, the backup -- the only copy off this machine -- stopped too.

const { withApp, seed } = require('../lib');

const twoShifts = (extra) => seed(Object.assign({
  shifts: ['A Company', 'B Company'],
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'E5', shift: 0, slot: 1 },
    { name: 'BRAVO', group: 'T/W', shift: 0, slot: 2 },
    { name: 'CHARLIE', group: 'M/T', shift: 1, slot: 1 },
    { name: 'DELTA', group: 'T/W', shift: 1, slot: 2 },
  ],
}, extra || {}));

// Puts realignment history into storage before any app script runs, which is the only way to
// exercise the cold start -- the load that happens while the global `state` is still null.
const withHistory = (desc, depName, groupId, dayOffset) => twoShifts(desc) + `;(function () {
  const s = JSON.parse(localStorage.getItem('sm_state'));
  const d = new Date(); d.setDate(d.getDate() + (${dayOffset}));
  const when = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
  s.deputies.find((x) => x.name === ${JSON.stringify(depName)})
    .daysOffHistory = [{ effectiveDate: when, groupId: ${JSON.stringify(groupId)} }];
  localStorage.setItem('sm_state', JSON.stringify(s));
})();`;

exports.name = 'one company\'s sheet leaves the others alone, a due realignment moves the roster, '
  + 'and the backup runs whatever the master did';

exports.run = async (base, t) => {
  // ---- 1. importing A Company does not re-cap B Company --------------------------------------
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const shA = state.shifts[0].id, shB = state.shifts[1].id;
      // Each company sets its own capacity for the same shared group.
      state.groups.forEach((g) => {
        g.slotsByShift = {};
        g.slotsByShift[shA] = 4;
        g.slotsByShift[shB] = 9;
      });

      current.shiftId = shA;
      // The real sheet leads with a blank cell on the heading row and carries all seven columns.
      const parsed = parseAlignment([
        '\tM/T\tT/W\tW/R\tR/F\tF/S\tS/S\tS/M',
        '1\tALPHA\tBRAVO\tCHARLIE\tDELTA\tECHO\tFOXTROT\tGOLF',
        '2\tHOTEL\tINDIA\tJULIET\tKILO\tLIMA\tMIKE\tNOVEMBER',
      ].join('\n'));
      applyAlignment(parsed, true, '4th Quarter');

      const mt = state.groups.find((g) => g.name === 'M/T');
      return {
        aCompany: groupCapacity(mt, shA),
        bCompany: groupCapacity(mt, shB),
        parsedOk: !parsed.error,
      };
    });

    t.soft(out.parsedOk, 'the sheet read as a realignment');
    t.softEq(out.bCompany, 9, 'B Company keeps the capacity it set');
    t.soft(out.aCompany !== 9, 'and A Company takes the one off its own sheet', String(out.aCompany));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- 2. a realignment that has come due shows up on the setup screens too -------------------
  // The daily lineup was always right -- it reads the dated history. It was the Roster, the
  // realignment tables and the weekly totals that went on showing the old group.
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const dep = state.deputies.find((d) => d.name === 'ALPHA');
      const wasGroup = dep.groupId;
      const toGroup = state.groups.find((g) => g.name === 'R/F').id;

      // Finalized a fortnight ago, effective yesterday: the date has come and gone.
      dep.daysOffHistory = [{ effectiveDate: addDays(todayStr(), -1), groupId: toGroup }];
      localStorage.setItem('sm_state', JSON.stringify(state));

      // What a reload does with it, which is where the catch-up lives.
      state = validate(JSON.parse(localStorage.getItem('sm_state')));
      const after = state.deputies.find((d) => d.name === 'ALPHA');
      return {
        wasGroup, toGroup,
        rosterShows: after.groupId,
        dailyShows: daysOffGroupId(after, todayStr()),
        weeklyOffThursday: onDutyByWeekday(state.shifts[0].id)[4].off,
      };
    });

    t.softEq(out.rosterShows, out.toGroup,
      'the Roster shows the group the deputy is actually in now');
    t.softEq(out.dailyShows, out.toGroup, 'and the daily lineup agrees with it');
    t.soft(out.rosterShows !== out.wasGroup, 'rather than last quarter\'s group');
    t.soft(out.weeklyOffThursday >= 1,
      'the weekly totals count them off on their new days', String(out.weeklyOffThursday));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and one that has not come due yet is left where it is ---------------------------------
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const dep = state.deputies.find((d) => d.name === 'ALPHA');
      const wasGroup = dep.groupId;
      const toGroup = state.groups.find((g) => g.name === 'R/F').id;
      const startsOn = addDays(todayStr(), 21);

      dep.daysOffHistory = [{ effectiveDate: startsOn, groupId: toGroup }];
      localStorage.setItem('sm_state', JSON.stringify(state));
      state = validate(JSON.parse(localStorage.getItem('sm_state')));

      const after = state.deputies.find((d) => d.name === 'ALPHA');
      return {
        wasGroup, toGroup, startsOn,
        rosterShows: after.groupId,
        onTheDay: daysOffGroupId(after, startsOn),
      };
    });

    t.softEq(out.rosterShows, out.wasGroup,
      'a realignment three weeks out does not move anybody yet');
    t.softEq(out.onTheDay, out.toGroup, 'but it is waiting for the day it starts');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the catch-up may not reach for the global state ----------------------------------------
  // validate() runs on the right-hand side of `state = validate(raw) || seedState()`, so while it
  // is running the global `state` is either null (cold start) or the PREVIOUS schedule (master
  // reload, restore). The first version of catchUpDaysOff went through daysOffGroupId() and
  // normalizeGroupSlots(), both of which read the global. A supervisor whose saved roster held any
  // realignment history opened the app to a blank page.
  //
  // This is the case the first version of this spec missed: it called validate() from a page that
  // had already booted, so the global was populated and the cold start was never exercised.
  await withApp(base, { init: withHistory({}, 'ALPHA', 'grp_RF', -1), waitForApp: false },
    async (page, pageErrors) => {
      await page.waitForTimeout(1200);
      const out = await page.evaluate(() => ({
        booted: typeof state === 'object' && state !== null,
        roster: (state.deputies.find((d) => d.name === 'ALPHA') || {}).groupId,
        rendered: document.body.textContent.replace(/\s+/g, ' ').trim().length,
      })).catch((e) => ({ evalError: e.message }));

      t.soft(pageErrors.length === 0,
        'a saved roster with realignment history opens instead of throwing on the way up',
        pageErrors[0]);
      t.soft(out.booted, 'the schedule is loaded');
      t.softEq(out.roster, 'grp_RF', 'and the group whose date has passed is written down');
      t.soft(out.rendered > 1000, 'the page has something on it', String(out.rendered));
    });

  // ---- and it works on the schedule it was handed, not the one already loaded ------------------
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(() => {
      const yesterday = addDays(todayStr(), -1);
      const mine = state.deputies.find((d) => d.name === 'ALPHA');
      const before = mine.groupId;

      // An entirely separate schedule, as a master reload or a restore hands one over. Its group
      // ids are its own -- resolving them against the loaded state's groups is the bug.
      const incoming = JSON.parse(JSON.stringify(state));
      incoming.groups = incoming.groups.map((g) => ({ ...g, id: 'other_' + g.id }));
      incoming.deputies = incoming.deputies.map((d) => ({
        ...d, groupId: 'other_' + d.groupId, groupSlot: 99,
      }));
      incoming.deputies.find((d) => d.name === 'ALPHA').daysOffHistory =
        [{ effectiveDate: yesterday, groupId: 'other_grp_RF' }];

      const validated = validate(incoming);
      return {
        incomingMoved: validated.deputies.find((d) => d.name === 'ALPHA').groupId,
        incomingRenumbered: validated.deputies.find((d) => d.name === 'ALPHA').groupSlot,
        loadedUntouched: state.deputies.find((d) => d.name === 'ALPHA').groupId === before,
        loadedSlotUntouched: state.deputies.find((d) => d.name === 'ALPHA').groupSlot !== 99,
      };
    });

    t.softEq(out.incomingMoved, 'other_grp_RF',
      'the incoming schedule is caught up against its own groups');
    t.softEq(out.incomingRenumbered, 1, 'and its seniority inside the group is renumbered');
    t.soft(out.loadedUntouched, 'the schedule already loaded is not altered on the way past');
    t.soft(out.loadedSlotUntouched, 'nor is its seniority renumbered by somebody else\'s reload');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- 3. the backup runs even when the master save threw ------------------------------------
  // This is the one that fails quietest: the schedule is kept on this computer either way, so
  // nothing on screen looks wrong, and the folder copy just stops being written.
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      let backups = 0;
      queueAutoBackup = () => { backups++; };

      // A master that cannot be written: unreachable share, a conflict, a lost permission.
      saveStateToMaster = () => Promise.reject(new Error('Master unavailable'));
      await saveState();
      const afterFailure = backups;

      saveStateToMaster = () => Promise.resolve();
      await saveState();
      return { afterFailure, afterSuccess: backups };
    });

    t.softEq(out.afterFailure, 1,
      'a save the shared master refused still queues the backup');
    t.softEq(out.afterSuccess, 2, 'and a save that worked queues it as before');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the queue is not left broken by the refusal --------------------------------------------
  // A rejection that is not handled poisons saveQueue, and every save after it is dropped.
  await withApp(base, { init: twoShifts() }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      let wrote = 0;
      saveStateToMaster = () => Promise.reject(new Error('Master unavailable'));
      await saveState();
      saveStateToMaster = () => { wrote++; return Promise.resolve(); };
      await saveState();
      await saveState();
      return wrote;
    });
    t.softEq(out, 2, 'saving keeps working after the share comes back');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
