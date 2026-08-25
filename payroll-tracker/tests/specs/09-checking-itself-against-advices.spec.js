'use strict';
// Every deduction rule, re-run against the money the county actually paid, on five real 2026
// advices at once. This is what the "the arithmetic was checked against N of your own advices"
// banner claims, and this spec is that claim written down.
//
// It is the same money as 04, coming the other way round. 04 starts from hours and asks whether
// the check comes out right. This starts from a parsed advice and asks whether the rules
// reproduce it -- which is what the app does at runtime, on whatever the deputy has loaded, and
// it has to keep working when the hours have not been entered at all.
//
// **The rules are checked on the advice's own gross, never on your sheet.** That separation is
// the point. Run the tax rules against a fortnight nobody has filled in and every line reports
// as hundreds of dollars wrong, when nothing is wrong with any of them -- an alarm that fires
// on an empty timesheet is an alarm nobody reads.

const { withApp, seed } = require('../lib');
const ADVICES = require('../fixtures/advices');

exports.name = 'the rules reproduce five real advices, with no hours entered at all';

const load = (stubs, extra) => seed(Object.assign({
  daysOffGroup: '',                        // deliberately no hours anywhere
  anchorPeriodEnd: '2026-08-09',
  federal: { status: 'single', multipleJobs: false, dependentsCredit: 2000,
             otherIncome: 0, deductionsW4: 0, extra: 0 },
  stubs,
}, extra || {}));

exports.run = async (base, t) => {
  await withApp(base, { init: load(ADVICES) }, async (page, pageErrors) => {
    const v = await page.evaluate(() => {
      const r = verifyAllStubs();
      return { checked: r.checked, exact: r.exact,
               byLine: r.byLine.map((b) => b.what + ' ' + (b.worst / 100).toFixed(2)) };
    });
    t.softEq(v.checked, 5, 'all five advices were checked');

    // Two of the five carry a $70 line the advice prints as "(More)". No rule predicts a
    // one-off, so those two are expected to be out by exactly it and no more -- and the app has
    // to say so rather than quietly widening a rule to swallow it.
    t.softEq(v.exact, 3, 'three match with nothing else done', v.byLine.join('; '));
    t.softEq(v.byLine.length, 2, 'and only two lines are reported out', v.byLine.join('; '));
    t.soft(v.byLine.every((b) => /70\.00$/.test(b)),
      'both of them by exactly the one-off, to the cent', v.byLine.join('; '));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- with the one-offs recorded, the arithmetic is exact on all five ------------------
  await withApp(base, { init: load(ADVICES) }, async (page) => {
    const v = await page.evaluate(() => {
      // What the "Record them as one-offs for this period" button does.
      for (const st of state.stubs) {
        const cmp = compareStub(st);
        if (!cmp) continue;
        for (const r of cmp.rows) {
          if (r.mine !== null || !r.stub || r.group === 'Totals' || r.group === 'Your hours') continue;
          state.periodAdjust[st.periodEnd] = (state.periodAdjust[st.periodEnd] || [])
            .concat([{ code: r.what, group: r.group, amount: r.stub / 100 }]);
        }
      }
      const r = verifyAllStubs();
      return { exact: r.exact, byLine: r.byLine.map((b) => b.what) };
    });
    t.softEq(v.exact, 5, 'every line of every advice, to the penny', v.byLine.join('; '));
  });

  // ---- the two questions stay apart -----------------------------------------------------
  await withApp(base, { init: load(ADVICES) }, async (page) => {
    const one = await page.evaluate(() => {
      const cmp = compareStub(state.stubs.find((s) => s.periodEnd === '2026-08-09'));
      return {
        exact: cmp.exact, hoursMatch: cmp.hoursMatch,
        hoursOff: cmp.hoursOff.length,
        ruleOff: cmp.ruleOff.length,
        // Only the deduction rows are recomputed; the earnings rows are the sheet's.
        groups: [...new Set(cmp.rows.map((r) => r.group))],
      };
    });
    t.softEq(one.exact, true, 'with no hours entered the arithmetic is still exact');
    t.softEq(one.hoursMatch, false, 'while the hours plainly do not agree');
    t.soft(one.hoursOff > 0, 'and the hours that differ are reported, separately');
    t.softEq(one.ruleOff, 0, 'without a single rule being blamed for it');
    t.soft(one.groups.indexOf('Your hours') >= 0, 'the sheet comparison is its own band on the screen',
      one.groups.join(', '));
  });

  // ---- a rule that really is wrong is still caught -------------------------------------
  // The separation above must not have turned the check into one that always passes.
  await withApp(base, { init: load(ADVICES) }, async (page) => {
    const v = await page.evaluate(() => {
      state.deductions.find((d) => d.code === 'PERS STNDRD').pct = 9.5;
      const r = verifyAllStubs();
      return { exact: r.exact, byLine: r.byLine.map((b) => b.what) };
    });
    t.softEq(v.exact, 0, 'nudge OPERS half a point and not one advice matches');
    t.soft(v.byLine.indexOf('PERS STNDRD') >= 0, 'and OPERS is named as the line that moved',
      v.byLine.join('; '));
  });

  // ---- the W-4 comes off the advice -----------------------------------------------------
  // Federal withholding is out by the dependent credit -- $76.92 a period on a $2,000 credit --
  // if this is not read across, and that is a difference big enough to send somebody to payroll
  // over nothing.
  await withApp(base, { init: load(ADVICES, { federal: { status: 'single', dependentsCredit: 0 } }) },
    async (page) => {
    const v = await page.evaluate(() => {
      const before = verifyAllStubs().exact;
      state.federal.fromAdvice = false;
      adoptFromStub(state.stubs[state.stubs.length - 1]);
      return { before, after: verifyAllStubs().exact, credit: state.federal.dependentsCredit,
               exemptions: state.ohio.exemptions, status: state.federal.status };
    });
    t.softEq(v.before, 0, 'without the W-4 read across, nothing matches');
    t.softEq(v.credit, 2000, 'the dependent credit is read off the advice');
    t.softEq(v.status, 'single', 'along with the filing status');
    t.softEq(v.exemptions, 1, 'and the Ohio exemptions');
    t.softEq(v.after, 3, 'and then the arithmetic comes right again');
  });
};
