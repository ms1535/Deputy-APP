'use strict';
// Two posts sharing a number in the print order. Michael had two pairs of them on his Posts tab.
//
// A new post took `state.posts.length + 1` as its place in the order. That is the same as the last
// post's number only while nothing has ever been removed -- remove one and the next post made
// takes a number something else already has. Then the two of them tie, and which prints first is
// whatever the sort does with a tie: not an order anybody chose, and not stable.
//
// The print order is the one column on that page whose whole job is to say which comes first.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';

const orders = (page) => page.evaluate(() => state.posts
  .map((p) => ({ name: p.name, at: (p.order || {})[current.shiftId] }))
  .sort((a, b) => a.at - b.at));

exports.name = 'a new post takes a place in the print order that nothing else has';

exports.run = async (base, t) => {
  // ---- made after a removal ---------------------------------------------------------------------
  // Driven through the Add dialog rather than the code behind it, so it asks the same question of
  // any build: after removing a post, do the next ones made get places of their own?
  await withApp(base, {
    init: seed({
      posts: [{ name: 'AAA', min: 1 }, { name: 'BBB', min: 1 }, { name: 'CCC', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'AAA' }],
    }),
  }, async (page, pageErrors) => {
    const add = (name) => page.evaluate(async (n) => {
      setupOpen = true; applySetupMode(); showTab('posts');
      await new Promise((r) => setTimeout(r, 40));
      const opened = addPost('regular');
      await new Promise((r) => setTimeout(r, 200));
      const box = document.getElementById('npName');
      box.value = n;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 40));
      Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => b.textContent.trim() === 'Add').click();
      await new Promise((r) => setTimeout(r, 200));
      const anyway = Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => b.textContent.trim() === 'Add it anyway');
      if (anyway) { anyway.click(); await new Promise((r) => setTimeout(r, 150)); }
      await opened;
    }, name);

    await page.evaluate((d) => {
      current.date = d;
      /* Remove one first -- this is what makes length + 1 collide with a number in use. */
      state.posts = state.posts.filter((p) => p.name !== 'BBB');
      saveState();
    }, DAY);
    await add('DDD');
    await add('EEE');

    const after = await orders(page);
    const places = after.map((x) => x.at);
    t.softEq(new Set(places).size, places.length,
      'every post has a place of its own, after one was removed and two more made',
      JSON.stringify(after));
    const at = (n) => (after.find((x) => x.name === n) || {}).at;
    t.soft(at('DDD') > at('CCC') && at('EEE') > at('DDD'),
      'and a new post goes after the ones already there, in the order they were made',
      JSON.stringify(after));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a schedule already carrying duplicates heals itself on load ------------------------------
  // These are saved in real schedules already, so the fix has to reach them without anybody being
  // told to go and sort their Posts tab out by hand.
  const withOrders = (names, places) => seed({
    posts: names.map((n) => ({ name: n, min: 1 })),
    deputies: [{ name: 'ALPHA', group: 'M/T', post: names[0] }],
  }) + `;(${function (spec) {
    const raw = JSON.parse(localStorage.getItem('sm_state'));
    const shiftId = raw.shifts[0].id;
    raw.posts.forEach((p) => { p.order = {}; p.order[shiftId] = spec[p.name]; });
    localStorage.setItem('sm_state', JSON.stringify(raw));
  }})(${JSON.stringify(places)})`;

  await withApp(base, {
    init: withOrders(['AAA', 'BBB', 'CCC', 'DDD'],
      /* Two pairs on the same number, the way the old numbering left them. */
      { AAA: 1, BBB: 2, CCC: 2, DDD: 4 }),
  }, async (page, pageErrors) => {
    const after = await orders(page);
    const places = after.map((x) => x.at);
    t.softEq(new Set(places).size, places.length,
      'a schedule saved with two posts on the same number comes back with none sharing',
      JSON.stringify(after));
    t.softEq(places.join(','), '1,2,3,4',
      'numbered from one with no gaps, the way the Posts tab shows it',
      JSON.stringify(after));
    t.softEq(after.map((x) => x.name).join(','), 'AAA,BBB,CCC,DDD',
      'and in the order they were already in -- healing the numbers must not reshuffle the sheet',
      JSON.stringify(after));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a sound list is left exactly as it is ----------------------------------------------------
  // Renumbering on every load would make one supervisor's copy differ from another's for no reason,
  // and the print order is shared through the master.
  await withApp(base, {
    init: withOrders(['AAA', 'BBB', 'CCC'], { AAA: 1, BBB: 2, CCC: 3 }),
  }, async (page, pageErrors) => {
    const after = await orders(page);
    t.softEq(JSON.stringify(after.map((x) => x.name + ':' + x.at)),
      JSON.stringify(['AAA:1', 'BBB:2', 'CCC:3']),
      'a list with nothing wrong with it comes back exactly as it was saved',
      JSON.stringify(after));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
