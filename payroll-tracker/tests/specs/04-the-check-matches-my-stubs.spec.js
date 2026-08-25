'use strict';
// The five advices this app was built from, worked out from nothing but the hours and the
// rules, and checked against what the county actually paid -- to the penny, every line.
//
// This is the spec the whole app answers to. Every rate, every base and every tax table in
// sections 3 and 4 of the app is only justified by this file passing. If a change to a
// withholding table or a deduction base is right, these numbers still come out; if it is
// wrong, they do not, and that is the only way to tell the difference.
//
// Two of the five carry a $70 line the advice prints as "(More)" (`once`, in cents). No rule can predict a
// one-off, so it is recorded against the period it happened in -- which is the behaviour
// being checked at the bottom.

const { withApp, seed, checkFor, dedCents } = require('../lib');

exports.name = 'the check works out to the penny against five real advices';

// Hours as they were actually worked, keyed by period ending.
// No days-off group: every hour is stated, so the spec is about the money and not the roster.
const eights = (start, n) => {
  const out = {};
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10) + i));
    out[d.toISOString().slice(0, 10)] = [{ code: 'REG', hours: 8 }];
  }
  return out;
};

const ADVICES = [
  { periodEnd: '2026-06-14', gross: 430240, taxable: 349149, deductions: 202791, net: 227449,
    days: eights('2026-06-01', 10),
    lines: { 'MEDICARE TX': 5723, 'FED TAX': 35159, 'STATE TX': 10424,
             'COLUMBUS FUL': 9867, 'BALTMORE ADJ': 3947, 'SDIT2307': 3467, 'PERS STNDRD': 43024 } },

  { periodEnd: '2026-06-28', gross: 495684, taxable: 408099, deductions: 235655, net: 259529,
    days: Object.assign(eights('2026-06-15', 9),
      { '2026-06-25': [{ code: 'PRSNLPAY', hours: 8 }],
        '2026-06-26': [{ code: 'HOLWK1.5', hours: 8 }],
        '2026-06-19': [{ code: 'REG', hours: 8 }, { code: 'NON CASH', hours: 5 }] }),
    once: 7000,
    lines: { 'MEDICARE TX': 6672, 'FED TAX': 48128, 'STATE TX': 12997,
             'COLUMBUS FUL': 11503, 'BALTMORE ADJ': 4601, 'SDIT2307': 4056, 'PERS STNDRD': 49518 } },

  { periodEnd: '2026-07-12', gross: 495184, taxable: 407599, deductions: 228489, net: 266695,
    // ten regular days plus the holiday worked, which is a day of its own -- putting the
    // holiday on top of a regular day would read as eighty hours, not eighty-eight.
    days: Object.assign(eights('2026-06-29', 10), { '2026-07-09': [{ code: 'HOLWK1.5', hours: 8 }] }),
    lines: { 'MEDICARE TX': 6664, 'FED TAX': 48018, 'STATE TX': 12972,
             'COLUMBUS FUL': 11490, 'BALTMORE ADJ': 4596, 'SDIT2307': 4051, 'PERS STNDRD': 49518 } },

  { periodEnd: '2026-07-26', gross: 430740, taxable: 349649, deductions: 209950, net: 220290,
    days: Object.assign(eights('2026-07-13', 10),
      { '2026-07-17': [{ code: 'REG', hours: 8 }, { code: 'NON CASH', hours: 5 }] }),
    once: 7000,
    lines: { 'MEDICARE TX': 5730, 'FED TAX': 35269, 'STATE TX': 10444,
             'COLUMBUS FUL': 9879, 'BALTMORE ADJ': 3952, 'SDIT2307': 3472, 'PERS STNDRD': 43024 } },

  { periodEnd: '2026-08-09', gross: 430240, taxable: 349149, deductions: 202791, net: 227449,
    days: eights('2026-07-27', 10),
    lines: { 'MEDICARE TX': 5723, 'FED TAX': 35159, 'STATE TX': 10424,
             'COLUMBUS FUL': 9867, 'BALTMORE ADJ': 3947, 'SDIT2307': 3467, 'PERS STNDRD': 43024 } },
];

exports.run = async (base, t) => {
  for (const a of ADVICES) {
    const init = seed({ daysOffGroup: '', anchorPeriodEnd: a.periodEnd, days: a.days });
    await withApp(base, { init }, async (page, pageErrors) => {
      if (a.once) {
        await page.evaluate(([pe, amt]) => {
          state.periodAdjust[pe] = [{ code: '(More)', group: 'Other', amount: amt / 100, note: '' }];
        }, [a.periodEnd, a.once]);
      }
      const c = await checkFor(page, a.periodEnd);
      const on = ' on the ' + a.periodEnd + ' advice';

      t.softEq(c.gross, a.gross, 'gross pay' + on);
      t.softEq(c.taxable, a.taxable, 'taxable pay' + on);
      for (const code of Object.keys(a.lines)) {
        t.softEq(dedCents(c, code), a.lines[code], code + on);
      }
      t.softEq(c.dedTotal, a.deductions, 'total deductions' + on);
      t.softEq(c.net, a.net, 'take-home' + on);
      t.soft(pageErrors.length === 0, 'nothing threw' + on, pageErrors[0]);
    });
  }

  // Without the one-off recorded, the app must be out by exactly it -- and say so, rather than
  // bending a rule to swallow $70 that no rule explains.
  const a = ADVICES[1];
  await withApp(base, { init: seed({ daysOffGroup: '', anchorPeriodEnd: a.periodEnd, days: a.days }) }, async (page) => {
    const c = await checkFor(page, a.periodEnd);
    t.softEq(c.net - a.net, a.once, 'with the one-off not recorded, the estimate is out by exactly it');
  });
};
