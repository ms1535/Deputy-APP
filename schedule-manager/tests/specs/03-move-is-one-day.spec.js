'use strict';
// A move is for ONE DAY.
//
// The behaviour asked for, in the words it was asked for: "if someone's standing assignment is
// E5 but they got moved to hospital watch today, E5 shows a gap today (since their normal
// person isn't there), and hospital watch shows filled". And then: "next day, they snap back to
// their default post automatically unless moved again".
//
// The snap-back is the part that has to be guarded. Anything that quietly carries a move
// forward turns a one-day cover into a permanent reassignment nobody decided to make.

const { withApp, seed, dayOf } = require('../lib');

exports.name = 'a move covers one day and snaps back the next';

const WED = '2026-08-12', THU = '2026-08-13';

const roster = {
  posts: [{ name: 'E5', min: 1 }, { name: 'Hospital Watch', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'E5' },
    { name: 'BRAVO', group: 'M/T', post: 'E5' },
  ],
};

exports.run = async (base, t) => {
  // ---- the move, seeded ----------------------------------------------------------------
  await withApp(base, {
    init: seed(Object.assign({}, roster, {
      days: { [WED]: { moves: { ALPHA: 'Hospital Watch' } } },
    })),
  }, async (page, pageErrors) => {
    const wed = await dayOf(page, WED);
    const e5 = wed.byPost.find((b) => b.name === 'E5');
    const hw = wed.byPost.find((b) => b.name === 'Hospital Watch');

    t.soft(hw.filled === 1 && hw.gap === 0, 'hospital watch shows filled');
    t.soft(wed.working.find((w) => w.name === 'ALPHA').post === 'Hospital Watch',
      'the moved deputy is at the post they were moved to');
    t.soft(wed.working.find((w) => w.name === 'ALPHA').moved === true,
      'the move is flagged as a move, not shown as their standing post');
    t.soft(e5.filled === 1, 'E5 keeps the deputy who was not moved');
    t.soft(e5.away.some((a) => /ALPHA/.test(a) && /moved to Hospital Watch/.test(a)),
      'E5 says where its missing deputy went', e5.away.join('; '));

    // The lock: one body, one slot. ALPHA cannot be counted at E5 as well.
    const used = await page.evaluate((d) => {
      const m = usedUpOn(d);
      return Array.from(m.entries()).map(([id, v]) => deputy(id).name + '@' + postName(v.postId));
    }, WED);
    t.soft(used.filter((u) => u.startsWith('ALPHA')).length === 1,
      'the moved deputy holds exactly one slot that day', used.join(', '));
    t.soft(used.includes('ALPHA@Hospital Watch'), 'and it is the post they were moved to', used.join(', '));

    // ---- the next day ------------------------------------------------------------------
    const thu = await dayOf(page, THU);
    t.soft(thu.working.find((w) => w.name === 'ALPHA').post === 'E5',
      'the next day they are back at their standing post');
    t.soft(thu.working.find((w) => w.name === 'ALPHA').moved === false,
      'and are no longer flagged as moved');
    t.soft(thu.byPost.find((b) => b.name === 'Hospital Watch').filled === 0,
      'the post they covered is empty again the next day');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the gap the move opens up --------------------------------------------------------
  // One deputy standing at E5, moved away: E5 is short, and it says why.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Hospital Watch', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
      days: { [WED]: { moves: { ALPHA: 'Hospital Watch' } } },
    }),
  }, async (page) => {
    const wed = await dayOf(page, WED);
    const e5 = wed.byPost.find((b) => b.name === 'E5');
    t.soft(e5.gap === 1, 'E5 shows a gap today because its normal person is not there',
      'gap was ' + e5.gap);
    t.soft(wed.gaps.includes('E5'), 'and E5 is listed among the day\'s gaps', wed.gaps.join(','));
    t.soft(wed.byPost.find((b) => b.name === 'Hospital Watch').gap === 0,
      'while hospital watch is no longer short');
  });

  // ---- undoing a move ------------------------------------------------------------------
  await withApp(base, {
    init: seed(Object.assign({}, roster, {
      days: { [WED]: { moves: { ALPHA: 'Hospital Watch' } } },
    })),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; renderAll(); }, WED);
    await page.evaluate(() => clearMove(state.deputies.find((x) => x.name === 'ALPHA').id));
    const wed = await dayOf(page, WED);
    t.soft(wed.working.find((w) => w.name === 'ALPHA').post === 'E5',
      'undoing the move puts them straight back at their standing post');
  });
};
