'use strict';
// Marking somebody off, and the second sheet.
//
// A mark-off is somebody ringing in. It has to land as a real leave record in the codes the
// leave book already uses, because the app and the paper are two records of the same absence
// and the paper is the one people believe. SK8 is the whole shift; SK4 is half of it and leaves
// the deputy standing their post for the rest of the day.
//
// And there are two sheets, read in opposite directions. The lineup answers "who is on E5" and
// goes on the wall. Roll call answers "where am I today", read down a list of names in front of
// the shift at 6am. Printing the lineup and reading it out means hunting for each name in turn.
// Both have to come off the printer as one page.

const { withApp, seed } = require('../lib');

exports.name = 'marking off writes the leave book code, and roll call prints by name';

const WED = '2026-08-12';

const roster = {
  posts: [{ name: 'JK-B1', min: 1 }, { name: 'JK-B2', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'JK-B1' },
    { name: 'BRAVO', group: 'M/T', post: 'JK-B2' },
  ],
};

// A call-off runs until it runs out, so the dialog takes a last day as well -- prefilled a few
// days out, because most of them last 3-5 and re-entering it every morning is the job this app
// exists to remove. `end` here is the last day off; leave it out for a single day.
const markOff = async (page, name, letters, hours, end) => {
  await page.evaluate((n) => {
    askMarkOff(state.deputies.find((d) => d.name === n).id);
  }, name);
  await page.waitForSelector('#markOffReason', { timeout: 4000 });
  await page.selectOption('#markOffReason', letters);
  await page.selectOption('#markOffHours', String(hours));
  await page.fill('#markOffEnd', end || WED);
  await page.evaluate(() => {
    const bs = document.querySelectorAll('#modalActions button');
    bs[bs.length - 1].click();
  });
  await page.waitForTimeout(250);
};

exports.run = async (base, t) => {
  // ---- the reasons on offer ---------------------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    // Fire it, do not await it: askMarkOff resolves only when the dialog is answered, and a
    // concise arrow hands that promise back to evaluate, which then waits for ever.
    await page.evaluate(() => { askMarkOff(state.deputies[0].id); });
    await page.waitForSelector('#markOffReason');
    const opts = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#markOffReason option')).map((o) => o.value));
    const labels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#markOffReason option')).map((o) => o.textContent));

    ['SK', 'FMS', 'FMV', 'FMC', 'PL', 'EPL'].forEach((code) => {
      t.soft(opts.includes(code), 'the list offers ' + code, opts.join(','));
    });
    t.soft(labels.some((l) => /Sick — self/.test(l)), 'sick, for themselves', labels.join(' | '));
    t.soft(labels.some((l) => /FMLA — family/.test(l)), 'FMLA for a family member', labels.join(' | '));
    t.soft(labels.some((l) => /Emergency personal leave/i.test(l)),
      'and emergency personal leave', labels.join(' | '));
    t.soft(!!(await page.$('#markOffHours')), 'and how much of the shift they are away for');
    // Eight or four, near enough always; anything smaller is an appointment. Offering six and
    // one alongside them only makes the common choice take longer to find.
    const hours = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#markOffHours option')).map((o) => o.value));
    t.soft(hours.join(',') === '8,4,2', 'a whole shift, half a shift, or an appointment',
      hours.join(','));
    await page.evaluate(() => closeModal(null));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a whole-shift mark-off ---------------------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    await markOff(page, 'ALPHA', 'SK', 8);

    const out = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const rec = state.leave.find((l) => l.start === d);
      return {
        type: rec && rec.type, hours: rec && rec.hours, source: rec && rec.source,
        end: rec && rec.end,
        working: day.working.map((x) => x.dep.name),
        onLeave: day.onLeave.map((x) => x.dep.name),
        gap: day.byPost.find((b) => b.post.name === 'JK-B1').gap,
        away: day.byPost.find((b) => b.post.name === 'JK-B1').away,
      };
    }, WED);

    t.softEq(out.type, 'SK8', 'the code is the one the leave book uses, hours and all');
    t.softEq(out.end, WED, 'and a call-off given one day covers one day');
    t.softEq(out.hours, 8, 'a whole shift');
    t.soft(!out.working.includes('ALPHA'), 'they are off the working list', out.working.join(','));
    t.soft(out.onLeave.includes('ALPHA'), 'and in the leave list');
    t.soft(out.gap === 1, 'their post is short', String(out.gap));
    t.soft(out.away.some((a) => /ALPHA/.test(a) && /SK8/.test(a)),
      'and says the reason', out.away.join('; '));
    t.soft(/mark-off/i.test(out.source || ''),
      'the record says it came from a mark-off, not the imported book', out.source);
  });

  // ---- half a shift -------------------------------------------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    await markOff(page, 'ALPHA', 'FMV', 4);

    const out = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const w = day.working.find((x) => x.dep.name === 'ALPHA');
      return {
        type: (state.leave[0] || {}).type,
        working: !!w,
        part: w ? (w.partLeave || []).map((l) => l.type + '/' + l.hours) : [],
        gap: day.byPost.find((b) => b.post.name === 'JK-B1').gap,
        flag: day.byPost.find((b) => b.post.name === 'JK-B1').partHalf,
      };
    }, WED);

    t.softEq(out.type, 'FMV4', 'four hours of FMLA family is written FMV4');
    t.soft(out.working, 'they are still at work for the rest of the day');
    t.soft(out.part.join(',') === 'FMV4/4', 'with the hours carried on them', out.part.join(','));
    /* This used to say the post was not short. It was: ALPHA is gone for four of the eight hours,
       and calling the post covered hid that. The app cannot know WHICH four hours, so it cannot say
       which half is covered -- it says the post is short and asks for the times to be checked.
       Over-reporting a gap with a note beats calling an empty post staffed. */
    t.soft(out.gap === 1, 'so their post shows short, because for half the shift it is',
      String(out.gap));
    t.soft(/check times/i.test(out.flag || ''),
      'and says why -- part-day leave, check the times -- rather than guessing which half',
      String(out.flag));
  });

  // ---- a call-off that runs several days --------------------------------------------------
  // Most do. Entering it once and having it hold until they are back is the point.
  await withApp(base, { init: seed(roster) }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    await markOff(page, 'ALPHA', 'SK', 8, '2026-08-14');

    const out = await page.evaluate(() => {
      const sh = state.shifts[0].id;
      const rec = state.leave[0] || {};
      const off = (d) => !buildDay(d, sh).working.some((x) => x.dep.name === 'ALPHA');
      return { start: rec.start, end: rec.end,
               wed: off('2026-08-12'), thu: off('2026-08-13'), fri: off('2026-08-14'),
               sat: off('2026-08-15') };
    });
    t.softEq(out.end, '2026-08-14', 'the last day off is kept');
    t.soft(out.wed && out.thu && out.fri, 'and they are out for every day of it',
      JSON.stringify(out));
    t.soft(!out.sat, 'but back the day after -- a call-off does not run on for ever',
      JSON.stringify(out));
  });

  // ---- marking off twice replaces, rather than stacking ---------------------------------------
  await withApp(base, { init: seed(roster) }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    await markOff(page, 'ALPHA', 'SK', 8);
    await markOff(page, 'ALPHA', 'FMS', 8);
    const recs = await page.evaluate((d) =>
      state.leave.filter((l) => l.start === d).map((l) => l.type), WED);
    t.soft(recs.length === 1, 'correcting a mark-off replaces it rather than stacking two',
      recs.join(','));
    t.softEq(recs[0], 'FMS8', 'and the corrected reason is the one that stands');
  });

  // ---- the roll call sheet ---------------------------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: Array.from({ length: 20 }, (_, i) => ({ name: 'JK-' + (i + 1), min: 1 })),
      deputies: Array.from({ length: 40 }, (_, i) => ({
        name: 'DEP' + String(i + 1).padStart(2, '0'), group: 'M/T',
        post: 'JK-' + ((i % 20) + 1),
      })),
      leave: [{ name: 'DEP01', type: 'SK8', start: WED, end: WED }],
    }),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(200);

    const rc = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('.rc-list li'));
      return {
        count: items.length,
        first: items[0] ? items[0].textContent.replace(/\s+/g, ' ').trim() : '',
        names: items.map((li) => (li.querySelector('.rc-name') || {}).textContent || ''),
        foot: (document.querySelector('.rc-foot') || {}).textContent || '',
      };
    });

    t.soft(rc.count === 39, 'roll call lists everybody working, and only them', String(rc.count));
    t.soft(rc.names.join(',') === rc.names.slice().sort().join(','),
      'in name order, because it is read down in front of the shift');
    t.soft(/DEP02/.test(rc.first) && /JK-2/.test(rc.first),
      'each line is a name and where they are working', rc.first);
    t.soft(/DEP01/.test(rc.foot) && /1/.test(rc.foot),
      'with who is not in at the foot', rc.foot.slice(0, 120));

    // ---- one page each, and neither sheet leaks into the other ---------------------------------
    const lineup = await page.pdf({ format: 'Letter', printBackground: true });
    t.soft((lineup.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length === 1,
      'the lineup is one page with every post filled');

    await page.evaluate(() => document.body.classList.add('mode-rollcall'));
    const roll = await page.pdf({ format: 'Letter', printBackground: true });
    t.soft((roll.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length === 1,
      'roll call is one page too');

    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(120);
    const modes = await page.evaluate(() => {
      const d = (sel) => {
        const el = document.querySelector(sel);
        return el ? getComputedStyle(el).display : 'missing';
      };
      const inRoll = { rollcall: d('.rollcall'), posts: d('.posts') };
      document.body.classList.remove('mode-rollcall');
      const inLineup = { rollcall: d('.rollcall'), posts: d('.posts') };
      return { inRoll, inLineup };
    });
    t.soft(modes.inRoll.rollcall !== 'none' && modes.inRoll.posts === 'none',
      'printing roll call gives the names and not the post grid', JSON.stringify(modes.inRoll));
    t.soft(modes.inLineup.posts !== 'none' && modes.inLineup.rollcall === 'none',
      'printing the lineup gives the post grid and not the names', JSON.stringify(modes.inLineup));

    // Every heading belongs to a block roll call does not print, so they leak through as
    // orphans above the names unless they are taken out with their block.
    await page.evaluate(() => document.body.classList.add('mode-rollcall'));
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(120);
    const heads = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#pane-today h2, #pane-today h3'))
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => el.textContent.trim()));
    t.soft(heads.length === 1, 'roll call carries one heading, its own', heads.join(' | '));
    t.soft(/Roll call/.test(heads[0] || ''), 'and it is the roll call heading', heads.join(' | '));
    await page.evaluate(() => document.body.classList.remove('mode-rollcall'));
    await page.emulateMedia({ media: 'screen' });
  });
};
