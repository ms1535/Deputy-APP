'use strict';
// The office still requires its legacy daily schedule form even though supervisors work from
// the new post-based PDF. This verifies that the form is filled from buildDay rather than asking
// somebody to type the same lineup a second time, and that it is a selectable print output.

const { withApp, seed } = require('../lib');

exports.name = 'the administrative schedule form fills from the current lineup and prints';
const DAY = '2026-08-12';

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      shifts: ['A-Co'],
      posts: [
        { name: 'JK-B1', min: 1 },
        { name: 'JK-B2', min: 1 },
        { name: 'Master Control', min: 1 },
        { name: 'Hospital Watch', min: 1 },
        { name: 'Transport', min: 1 },
      ],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'JK-B1' },
        { name: 'BRAVO', group: 'M/T', post: 'JK-B2' },
        { name: 'CONTROL', group: 'M/T', post: 'Master Control' },
        { name: 'WATCH', group: 'M/T', post: 'Hospital Watch', certified: true },
        { name: 'RUNNER', group: 'M/T', post: 'Transport', certified: true },
        { name: 'LEAVE', group: 'M/T', post: 'JK-B1' },
        { name: 'CALLED OFF', group: 'M/T', post: 'JK-B2' },
      ],
      leave: [{ name: 'LEAVE', type: 'VA8', start: DAY }],
      days: { [DAY]: { moves: { 'CALLED OFF': 'OFF' } } },
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => {
      current.date = d;
      current.shiftId = state.shifts[0].id;
      showTab('today');
      renderAdminPrintSheet();
    }, DAY);
    await page.waitForTimeout(150);

    const result = await page.evaluate(() => {
      const text = document.getElementById('adminPrintSheet').textContent;
      return {
        text,
        chooseButton: Array.from(document.querySelectorAll('#pane-today button'))
          .some((b) => b.textContent.includes('Choose what to print')),
        hasAdminChoice: choosePrint.toString().includes('Admin schedule form'),
      };
    });

    t.soft(result.chooseButton, 'the Today screen has one plain print chooser');
    t.soft(result.hasAdminChoice, 'the chooser offers the administrative schedule');
    t.soft(/Female Orientation \(B1\)[\s\S]*ALPHA/.test(result.text),
      'B1 is filled from the current post assignment');
    t.soft(/Male Inmate Workers \(B2\)[\s\S]*BRAVO/.test(result.text),
      'B2 is filled from the current post assignment');
    t.soft(/Control Center[\s\S]*CONTROL/.test(result.text),
      'support posts are filled too');
    t.soft(/Hospital Watches[\s\S]*WATCH/.test(result.text),
      'hospital watches are carried onto the form');
    t.soft(/Outside Runs[\s\S]*RUNNER/.test(result.text),
      'outside runs are carried onto the form');
    t.soft(/Approved Leave[\s\S]*LEAVE/.test(result.text),
      'approved leave is carried onto the form');
    t.soft(/Mark Offs[\s\S]*CALLED OFF/.test(result.text),
      'same-day mark offs are carried onto the form');

    await page.evaluate(() => document.body.classList.add('mode-admin-form'));
    await page.emulateMedia({ media: 'print' });
    const visible = await page.evaluate(() => ({
      form: getComputedStyle(document.getElementById('adminPrintSheet')).display,
      main: getComputedStyle(document.querySelector('main')).display,
    }));
    t.soft(visible.form !== 'none', 'the administrative form is selected for print');
    t.soft(visible.main === 'none', 'the new wall schedule is left out of that print job');

    const pdf = await page.pdf({ format: 'Letter', landscape: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    t.soft(pages === 1, 'the administrative form fits one sheet', pages + ' pages');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
