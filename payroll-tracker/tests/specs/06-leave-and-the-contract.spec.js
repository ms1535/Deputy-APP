'use strict';
// Vacation and sick are not a flat rate. They step up with years of service, on a table that
// comes out of the bargaining agreement, and the day somebody crosses a tier the accrual has to
// change on its own. Nobody is going to remember to come in here and edit a number on their
// eighth anniversary -- and if they did, the balance for every period before it would then be
// wrong, because the app would have used the new rate all the way back.
//
// So the banks are walked forward one period at a time from a stated opening balance, and the
// rate is looked up per period off the period's own end date. That is the whole design, and
// these are the cases it has to get right.

const { withApp, seed } = require('../lib');

exports.name = 'leave accrues off the contract tier for the years you had at the time';

// Hired 15 September 2011, so the fifteen-year step falls on 2026-09-15 -- between the pay
// period ending 2026-09-06 and the one ending 2026-09-20.
const HIRED = '2011-09-15';
const OPENING = { asOfPeriodEnd: '2026-08-09', vacation: 216.368, sick: 323.15, personal: 24, comp: 20.75 };

const bankAt = (page, end) => page.evaluate((e) => {
  const r = leaveThrough(e);
  return { bank: r.bank, rows: r.rows.map((x) => ({ end: x.end, earned: x.earned, used: x.used })) };
}, end);

exports.run = async (base, t) => {
  await withApp(base, { init: seed({ hireDate: HIRED, opening: OPENING, daysOffGroup: 'S/S' }) },
    async (page, pageErrors) => {

    // ---- which tier, and when it changes -------------------------------------------------
    const years = await page.evaluate(() => ({
      before: yearsOfServiceAt('2026-09-06'),
      after: yearsOfServiceAt('2026-09-20'),
      rateBefore: vacationRateAt('2026-09-06'),
      rateAfter: vacationRateAt('2026-09-20'),
    }));
    t.softEq(years.before, 14, 'the anniversary has not come round yet in early September');
    t.softEq(years.after, 15, 'and it has by the twentieth');
    t.softEq(years.rateBefore, 4.6, 'so the eight-year tier is still paying 4.6 hours a period');
    t.softEq(years.rateAfter, 6.2, 'and the fifteen-year tier takes over on its own');

    // ---- the walk forward ------------------------------------------------------------------
    const one = await bankAt(page, '2026-08-23');
    t.softEq(Math.round(one.bank.vacation * 1000) / 1000, 220.968,
      'one period on from the opening balance is one accrual on');
    t.softEq(one.rows.length, 1, 'and exactly one period was counted');

    const three = await bankAt(page, '2026-09-20');
    // 216.368 + 4.6 + 4.6 + 6.2
    t.softEq(Math.round(three.bank.vacation * 1000) / 1000, 231.768,
      'two periods at the old rate and one at the new');
    t.softEq(three.rows[2].earned.vacation, 6.2, 'the step-up lands in the period it falls in');
    t.softEq(three.rows[1].earned.vacation, 4.6, 'and not in the one before it');
    t.softEq(Math.round(three.bank.sick * 100) / 100, 336.95, 'sick accrues alongside it');

    // The opening balance is the line the app does not go behind. Everything before it is
    // payroll's record, not this app's, and asking for a date before it must not invent one.
    const back = await bankAt(page, '2026-07-26');
    t.softEq(back.rows.length, 0, 'nothing is counted before the opening balance');
    t.softEq(back.bank.vacation, 216.368, 'and the balance is the opening balance');

    // ---- leave taken comes off ---------------------------------------------------------
    const used = await page.evaluate(() => {
      addToDay('2026-08-18', 'VAC', 8);
      addToDay('2026-08-19', 'SICK', 4);
      const r = leaveThrough('2026-08-23');
      return { vac: r.bank.vacation, sick: r.bank.sick, row: r.rows[0].used };
    });
    t.softEq(Math.round(used.vac * 1000) / 1000, 212.968, 'a day of vacation comes off the bank');
    // 323.15 opening, plus the 4.6 this period accrues, less the four taken.
    t.softEq(Math.round(used.sick * 100) / 100, 323.75, 'and four hours sick off that one');
    t.softEq(used.row.vacation, 8, 'the period says what was drawn out of it');

    // ---- comp time is banked at time and a half ----------------------------------------
    const comp = await page.evaluate(() => {
      addToDay('2026-08-20', 'COMPEARN', 4);
      const p = buildPeriod('2026-08-23');
      return { earned: p.compEarned, gross: p.grossCents, bank: leaveThrough('2026-08-23').bank.comp };
    });
    t.softEq(comp.earned, 6, 'four hours worked banks six hours of comp');
    t.softEq(Math.round(comp.bank * 100) / 100, 26.75, 'and lands in the comp bank');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a cap stops the bank growing, in the period it is reached -----------------------
  await withApp(base, {
    init: seed({
      hireDate: HIRED, daysOffGroup: 'S/S',
      opening: { asOfPeriodEnd: '2026-08-09', vacation: 238, sick: 0, personal: 0, comp: 0 },
      contract: { vacationTiers: [{ afterYears: 0, hoursPerPeriod: 4.6 }], sickTiers: [{ afterYears: 0, hoursPerPeriod: 0 }],
                  vacationCap: 240, sickCap: 0, personalHoursPerYear: 0, personalGrantMonth: 0,
                  longevityTiers: [], longevityPaidAs: 'inRate' },
    }),
  }, async (page) => {
    const r = await bankAt(page, '2026-09-06');
    t.softEq(r.bank.vacation, 240, 'the bank stops at the cap rather than running past it');
    t.softEq(r.rows.length, 2, 'both periods were still counted');
  });

  // ---- with no opening balance the app says so rather than showing zero ----------------
  await withApp(base, { init: seed({ hireDate: HIRED, daysOffGroup: 'S/S' }) }, async (page) => {
    const r = await page.evaluate(() => leaveThrough('2026-08-23').incomplete);
    t.soft(r === true, 'with nothing to count from, the run reports itself incomplete');
  });
};
