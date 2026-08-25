'use strict';
// The advice PDFs are read in the browser with nothing installed, because the computer this
// runs on cannot install anything. This spec puts a real PDF -- Flate streams, text emitted
// three characters at a time, columns held apart by nothing but where they are drawn -- through
// the reader and checks it comes out as figures.
//
// The fixture is generated, not a copy of somebody's advice. See tests/fixtures/make-advice.js
// for why. It has the same geometry and invented money.
//
// Three things here have each been a bug in a stub reader before and are checked deliberately:
//
//   * "CURRENT" and "YTD" appear twice on the form, once for earnings and once for deductions.
//     Told apart by the wrong rule, a whole column of year-to-date lands in the current column
//     and every figure on the screen is a year out.
//   * A run of text is three characters. Joined too eagerly, "$4,000.00" and "$40,000.00"
//     become one number that is neither.
//   * Tax / Benefit / Other are printed as bare words in the deductions column. Read as
//     deductions they become three lines of nothing; read as headings they band the list.

const fs = require('fs');
const path = require('path');
const { withApp } = require('../lib');

exports.name = 'an advice PDF is read in the browser, with nothing installed';

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'advice.pdf');

exports.run = async (base, t) => {
  if (!fs.existsSync(FIXTURE)) {
    t.ok(false, 'the advice fixture is missing', 'run: node tests/fixtures/make-advice.js');
    return;
  }
  const bytes = Array.from(fs.readFileSync(FIXTURE));

  await withApp(base, {}, async (page, pageErrors) => {
    const stub = await page.evaluate(async (arr) => {
      const file = new File([new Uint8Array(arr)], 'advice.pdf', { type: 'application/pdf' });
      return await readStubFile(file);
    }, bytes);

    // ---- who and when -------------------------------------------------------------------
    t.softEq(stub.empNo, '99999', 'the employee number is read');
    t.softEq(stub.name, 'PAT Q TESTCASE', 'the name is read whole, not in three-letter pieces');
    t.softEq(stub.adviceDate, '2026-05-29', 'the advice date is read and turned round into a real date');
    t.softEq(stub.periodEnd, '2026-05-17', 'and so is the period ending, which is what files it');
    t.softEq(stub.adviceNo, '4400001', 'the advice number is read');
    t.softEq(stub.netPay, 1111.11, 'the advice amount off the top of the page is read');

    // ---- earnings -----------------------------------------------------------------------
    const earn = (c) => stub.earnings.find((e) => e.code === c) || {};
    t.softEq(stub.earnings.length, 3, 'all three earning lines are read',
      JSON.stringify(stub.earnings));
    t.softEq(earn('REG WAGES').current, 4000, 'regular wages this period');
    t.softEq(earn('REG WAGES').ytd, 40000, 'and year to date -- a separate figure, not the same one twice');
    t.softEq(earn('REG WAGES').rate, 50, 'the rate');
    t.softEq(earn('REG WAGES').hours, 80, 'and the hours');
    t.softEq(earn('HOLWK1.5').current, 600, 'the holiday worked line');
    // A line paying nothing this period but carrying a year-to-date figure is kept, because
    // the year-to-date is real money and the only place it is written down. It is the stub
    // *comparison* that ignores it, not the reader -- a reader that dropped it would lose the
    // only record of $800 of vacation already taken.
    t.softEq(earn('VAC WAGES').current, 0, 'a line paying nothing this period is still read');
    t.softEq(earn('VAC WAGES').ytd, 800, 'because its year-to-date figure is real money');

    // ---- deductions, and the bands they sit in ------------------------------------------
    const ded = (c) => stub.deductions.find((d) => d.code === c) || {};
    t.softEq(ded('MEDICARE TX').current, 60, 'Medicare this period');
    t.softEq(ded('MEDICARE TX').ytd, 600, 'Medicare year to date');
    t.softEq(ded('MEDICARE TX').employer, 60, 'and what the county paid in beside it');
    t.softEq(ded('MEDICARE TX').group, 'Tax', 'it is filed under the Tax band');
    t.softEq(ded('HEALTHCARE').group, 'Benefit', 'healthcare is filed under Benefit');
    t.softEq(ded('UNION DUES').group, 'Other', 'and union dues under Other');
    t.softEq(ded('PERS STNDRD').employerYtd, 6440, 'the employer year to date column is read too');
    t.soft(!stub.deductions.some((d) => /^(Tax|Benefit|Other)$/i.test(d.code)),
      'the band headings are not read as deductions in their own right',
      JSON.stringify(stub.deductions.map((d) => d.code)));

    // ---- the totals ---------------------------------------------------------------------
    t.softEq(stub.totals.gross, 4600, 'the earnings TOTAL line');
    t.softEq(stub.totals.grossHours, 88, 'and the hours on it');
    t.softEq(stub.totals.deductions, 1255, 'the deductions TOTAL line');
    t.softEq(stub.totals.employer, 704, 'and the employer column of it');
    t.softEq(stub.totals.taxable, 3880, 'taxable pay off the bottom of the page');
    t.softEq(stub.totals.net, 1111.11, 'net pay off the bottom of the page');
    t.softEq(stub.totals.netYtd, 29450, 'and net pay year to date');

    // ---- leave --------------------------------------------------------------------------
    // Codes are stored with the spaces taken out, because the form does not put them in
    // consistently -- see CODE_ALIASES in the app for what that is about.
    const lv = (c) => stub.leave.find((x) => x.code === c) || {};
    t.softEq(stub.leave.length, 4, 'all four leave banks are read');
    t.softEq(lv('VACLEAVE').balance, 120.5, 'the vacation balance');
    t.softEq(lv('VACLEAVE').earned, 4.6, 'what was earned this period');
    t.softEq(lv('VACLEAVE').used, 8, 'and what was used');
    t.softEq(lv('COMPTIME').balance, 12.75, 'the comp time balance');

    t.softEq(stub.warnings.length, 0, 'and it read cleanly', JSON.stringify(stub.warnings));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // Something that is not an advice has to be refused by name, not swallowed into a stub full
  // of nulls that then reads as "the county paid you nothing".
  await withApp(base, {}, async (page) => {
    const err = await page.evaluate(async () => {
      const file = new File([new Uint8Array([1, 2, 3, 4, 5])], 'cat.png', { type: 'image/png' });
      try { await readStubFile(file); return null; } catch (e) { return e.message; }
    });
    t.soft(err && /not a PDF/i.test(err), 'a file that is not a PDF is refused, and says so', String(err));
  });
};
