'use strict';
// The layer everything else sits on. A deputy in the M/T group is off Monday and Tuesday and
// works the other five days -- nobody types that in, it falls out of which column they are in
// on the quarterly sheet.
//
// The headcount at the foot of the realignment sheet is the check that the columns are right:
// everybody on the books, less the two groups whose days off land on that weekday. If that
// number is out by one against the paper, a name is in the wrong column -- which is exactly
// the mistake this is here to catch.

const { withApp, seed, dayOf } = require('../lib');

exports.name = 'days-off groups decide who is even in the building';

// 2026-08-10 is a Monday, through 2026-08-16 Sunday.
const MON = '2026-08-10', TUE = '2026-08-11', WED = '2026-08-12', SUN = '2026-08-16';

exports.run = async (base, t) => {
  const roster = {
    posts: [{ name: 'E5', min: 0 }],
    deputies: [
      { name: 'ALPHA', group: 'M/T', post: 'E5' },
      { name: 'BRAVO', group: 'T/W', post: 'E5' },
      { name: 'CHARLIE', group: 'S/M', post: 'E5' },
      { name: 'DELTA', group: 'W/R', post: 'E5' },
    ],
  };

  await withApp(base, { init: seed(roster) }, async (page, pageErrors) => {
    // ---- Monday: M/T and S/M are off ----------------------------------------------------
    const mon = await dayOf(page, MON);
    t.soft(mon.rdo.sort().join(',') === 'ALPHA,CHARLIE',
      'on a Monday the M/T and S/M groups are off', 'got ' + mon.rdo.join(','));
    t.soft(mon.working.map((w) => w.name).sort().join(',') === 'BRAVO,DELTA',
      'everybody else is working', 'got ' + mon.working.map((w) => w.name).join(','));

    // ---- Tuesday: M/T and T/W are off ---------------------------------------------------
    const tue = await dayOf(page, TUE);
    t.soft(tue.rdo.sort().join(',') === 'ALPHA,BRAVO',
      'on a Tuesday the M/T and T/W groups are off', 'got ' + tue.rdo.join(','));

    // ---- Wednesday: T/W and W/R are off; the M/T deputy is back ------------------------
    const wed = await dayOf(page, WED);
    t.soft(wed.rdo.sort().join(',') === 'BRAVO,DELTA',
      'on a Wednesday the T/W and W/R groups are off', 'got ' + wed.rdo.join(','));
    t.soft(wed.working.some((w) => w.name === 'ALPHA'),
      'the M/T deputy is back on Wednesday without anybody putting them back');

    // ---- Sunday: S/S and S/M are off ----------------------------------------------------
    const sun = await dayOf(page, SUN);
    t.soft(sun.rdo.join(',') === 'CHARLIE', 'on a Sunday the S/M group is off',
      'got ' + sun.rdo.join(','));

    // ---- the headcount line off the bottom of the paper ---------------------------------
    const duty = await page.evaluate(() => {
      // The headcount is per shift now, because the realignment sheet is per company.
      const d = onDutyByWeekday(state.shifts[0].id);
      return { Mon: d[1].onDuty, Tue: d[2].onDuty, Wed: d[3].onDuty, Sun: d[0].onDuty, total: d[1].onDuty + d[1].off };
    });
    t.soft(duty.total === 4, 'the headcount counts everybody on the books', 'got ' + duty.total);
    t.soft(duty.Mon === 2, 'Monday on duty is the roster less M/T and S/M', 'got ' + duty.Mon);
    t.soft(duty.Tue === 2, 'Tuesday on duty is the roster less M/T and T/W', 'got ' + duty.Tue);
    t.soft(duty.Wed === 2, 'Wednesday on duty is the roster less T/W and W/R', 'got ' + duty.Wed);
    t.soft(duty.Sun === 3, 'Sunday on duty is the roster less S/S and S/M', 'got ' + duty.Sun);

    // A deputy with no group on file is treated as working rather than quietly vanishing off
    // every day of the schedule.
    await page.evaluate(() => {
      state.deputies.push({ id: 'dep_x', name: 'NOGROUP', badge: '', rank: 'Deputy',
        shiftId: state.shifts[0].id, groupId: '', slot: 0, supervisor: false,
        standingPostId: state.posts[0].id, certs: [], active: true, note: '' });
    });
    const after = await dayOf(page, MON);
    t.soft(after.working.some((w) => w.name === 'NOGROUP'),
      'somebody with no days-off group set still shows up, rather than disappearing');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
