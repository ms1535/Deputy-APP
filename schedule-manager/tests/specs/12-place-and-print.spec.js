'use strict';
// Putting people on posts, and getting the result onto one sheet of paper.
//
// The realignment sheet carries no posts, so on the first day of a quarter every deputy is
// unplaced and every post is empty. The screen that showed that was a wall of red with no way
// to act on it: the supervisor could see 34 short posts and 50 spare deputies and had to open a
// dialog for each one. The tray fixes that -- press a name, press the post.
//
// And the lineup goes up by the desk, so it has to be ONE sheet. A schedule that runs onto a
// second page gets the second page thrown away, and the posts at the bottom of the alphabet are
// the ones that vanish.

const { withApp, seed } = require('../lib');

exports.name = 'deputies can be placed in two presses, and the lineup prints on one sheet';

const WED = '2026-08-12';

// Nobody has a standing post: the state a roster is in the moment it is imported.
const unplaced = (n) => {
  const deputies = [];
  for (let i = 0; i < n; i++) {
    deputies.push({ name: 'DEP' + String(i + 1).padStart(2, '0'), group: 'M/T' });
  }
  return deputies;
};

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: [{ name: 'JK-B1', min: 1 }, { name: 'JK-B2', min: 1 }, { name: 'Hospital Watch', min: 1 }],
      deputies: unplaced(3),
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);

    // ---- everyone with no post is on the screen, not just named in a warning ---------------
    const tray = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.picklist .pick')).map((b) => b.textContent.trim()));
    t.soft(tray.length === 3, 'every deputy with no post is in the tray', tray.join(','));
    t.soft(tray[0] === 'DEP01' && tray[2] === 'DEP03', 'in name order', tray.join(','));

    // ---- pressing a name lights it, and nothing else -----------------------------------------
    await page.click('.picklist .pick');
    await page.waitForTimeout(120);
    const lit = await page.evaluate(() => {
      const on = Array.from(document.querySelectorAll('.pick.picked'));
      const off = document.querySelector('.pick:not(.picked)');
      const c = (el) => el ? getComputedStyle(el).backgroundColor : '';
      return { count: on.length, name: on[0] ? on[0].textContent.trim() : null,
               pickedBg: c(on[0]), plainBg: c(off) };
    });
    t.soft(lit.count === 1, 'exactly one name is lit at a time', String(lit.count));
    t.soft(lit.name === 'DEP01', 'and it is the one pressed', lit.name);
    t.soft(lit.pickedBg !== lit.plainBg,
      'the picked name is a different colour from the rest -- losing track of which step you are '
      + 'on is the one thing that goes wrong with a two-step action',
      lit.pickedBg + ' vs ' + lit.plainBg);

    // ---- every post they can work offers to take them ---------------------------------------
    const offers = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.post li.dropline button')).map((b) => b.textContent.trim()));
    t.soft(offers.length === 2,
      'the posts they are qualified for offer to take them, and the off-site one does not',
      offers.join(' | '));
    t.soft(offers.every((o) => /DEP01/.test(o)),
      'and the button says who it would be placing', offers.join(' | '));

    // ---- pressing the post places them --------------------------------------------------------
    await page.click('.post li.dropline button');
    await page.waitForTimeout(250);
    const after = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const w = day.working.find((x) => x.dep.name === 'DEP01');
      return {
        post: w && w.postId ? postName(w.postId) : null,
        tray: document.querySelectorAll('.picklist .pick').length,
        stillLit: document.querySelectorAll('.pick.picked').length,
        b1: day.byPost.find((b) => b.post.name === 'JK-B1').filled,
      };
    }, WED);
    t.soft(after.post === 'JK-B1', 'they land on the post that was pressed', after.post);
    t.soft(after.b1 === 1, 'and the post counts them', String(after.b1));
    t.soft(after.tray === 2, 'they leave the tray', String(after.tray));
    t.soft(after.stillLit === 0, 'and nothing is left picked up', String(after.stillLit));

    // ---- it is a move, so it is for one day only -----------------------------------------------
    const tomorrow = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const w = day.working.find((x) => x.dep.name === 'DEP01');
      return w ? (w.postId ? postName(w.postId) : 'no post') : 'not working';
    }, '2026-08-13');
    t.soft(tomorrow === 'no post',
      'placing somebody from the tray is a move, so it does not carry to tomorrow', tomorrow);

    // ---- pressing the lit name again puts them down ---------------------------------------------
    await page.click('.picklist .pick');
    await page.waitForTimeout(100);
    await page.click('.picklist .pick');
    await page.waitForTimeout(100);
    const dropped = await page.evaluate(() => document.querySelectorAll('.pick.picked').length);
    t.soft(dropped === 0, 'pressing the lit name again lets go of it', String(dropped));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- one sheet ------------------------------------------------------------------------------
  // A full shift: every post filled, the long working list on screen, and it still has to come
  // off the printer as a single page.
  await withApp(base, {
    init: seed({
      posts: Array.from({ length: 34 }, (_, i) => ({ name: 'JK-' + (i + 1), min: 1 })),
      deputies: unplaced(50),
      leave: [{ name: 'DEP01', type: 'VA8', start: WED, end: WED }],
    }),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(200);

    const pdf = await page.pdf({ format: 'Letter', printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    t.soft(pages === 1, 'the lineup prints on a single sheet', pages + ' pages');

    // What survives onto the sheet, and what does not.
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(150);
    const shown = await page.evaluate(() => {
      const vis = (sel) => {
        const el = document.querySelector(sel);
        return !!el && getComputedStyle(el).display !== 'none';
      };
      return {
        posts: vis('.posts'),
        tray: vis('.tray'),
        controls: vis('#pane-today .noprint'),
        tables: vis('#pane-today .tablewrap'),
        offLine: vis('.printline'),
        offText: (document.querySelector('.printline') || {}).textContent || '',
      };
    });
    t.soft(shown.posts, 'the posts are on the sheet -- they are the schedule');
    t.soft(!shown.tray, 'the tray is not: it exists to be pressed');
    t.soft(!shown.controls, 'neither are the buttons');
    t.soft(!shown.tables, 'nor the long working list, which is for working from');
    t.soft(shown.offLine, 'but who is away is, because that is what gets asked of the sheet');
    t.soft(/DEP01/.test(shown.offText), 'naming them', shown.offText.slice(0, 120));
    await page.emulateMedia({ media: 'screen' });
  });
};
