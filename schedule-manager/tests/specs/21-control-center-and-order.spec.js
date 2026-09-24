'use strict';
// Two things a supervisor found on the floor.
//
// The Control Center certification was read off the post's NAME, and only matched the spelling
// "Master Control". The office calls it the Control Center -- the admin form itself lists both
// for the same block -- so a post named the way the office names it had no requirement at all.
// Anybody could be put in there and nothing said otherwise. Nothing was deleted; it stopped
// matching, which is worse, because a missing tick is visible and a rule that quietly stopped
// applying is not.
//
// And the print order was a number you typed with nothing behind it. Move a post to 33 while
// another one is already 33 and both sat on 33; the tie fell to alphabetical order, so the sheet
// printed in an order nobody chose while the screen showed numbers that were not true.

const { withApp, seed } = require('../lib');

const shiftId = 'sh_1';

exports.name = 'the Control Center needs its certification, and the print order renumbers itself';

exports.run = async (base, t) => {
  // ---- the certification holds whichever name the post goes by ----------------------------
  await withApp(base, {
    init: seed({
      posts: [
        { name: 'Master Control', min: 1 },
        { name: 'Control Center', min: 1 },
        { name: 'Control Centre', min: 1 },
        { name: 'Booking', min: 1 },
      ],
      deputies: [
        { name: 'UNTRAINED', group: 'M/T' },
        { name: 'TRAINED', group: 'M/T', masterControlTrained: true },
      ],
    }),
  }, async (page, pageErrors) => {
    const rules = await page.evaluate(() => {
      const untrained = state.deputies.find((d) => d.name === 'UNTRAINED');
      const trained = state.deputies.find((d) => d.name === 'TRAINED');
      const out = {};
      state.posts.forEach((p) => {
        out[p.name] = {
          needs: requiresMasterControlTraining(p),
          untrained: canWorkPost(untrained, p),
          trained: canWorkPost(trained, p),
        };
      });
      return out;
    });

    ['Master Control', 'Control Center', 'Control Centre'].forEach((name) => {
      t.soft(rules[name] && rules[name].needs,
        name + ' requires the certification', JSON.stringify(rules[name]));
      t.soft(rules[name] && !rules[name].untrained,
        'and an uncertified deputy cannot be put in it', JSON.stringify(rules[name]));
      t.soft(rules[name] && rules[name].trained,
        'while a certified one can', JSON.stringify(rules[name]));
    });
    t.soft(rules.Booking && !rules.Booking.needs,
      'an ordinary post is unaffected', JSON.stringify(rules.Booking));

    // It is a tick on the post now, so it survives the post being renamed to anything.
    const survives = await page.evaluate(() => {
      const p = state.posts.find((x) => x.name === 'Control Center');
      editPost(p.id, 'name', 'The Bubble');
      return requiresMasterControlTraining(post(p.id));
    });
    t.soft(survives,
      'and renaming the post keeps it, because the rule is on the post and not on its spelling');

    // And it can be set by hand on a post whose name says nothing about it -- through the "who can
    // work it" choice on the post's own row, which is the only way a supervisor can reach it.
    const byHand = await page.evaluate(async () => {
      setupOpen = true; applySetupMode(); showTab('posts');
      await new Promise((r) => setTimeout(r, 60));
      const p = state.posts.find((x) => x.name === 'Booking');
      const pick = document.querySelector('tr[data-post="' + p.id + '"] select.post-kind');
      pick.value = 'control';
      pick.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      /* If anybody standing on it is untrained, it asks first. Say yes. */
      const yes = Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => b.textContent.trim() === 'Change it');
      if (yes) { yes.click(); await new Promise((r) => setTimeout(r, 150)); }
      return { needs: requiresMasterControlTraining(post(p.id)),
               untrained: canWorkPost(state.deputies.find((d) => d.name === 'UNTRAINED'), post(p.id)) };
    });
    t.soft(byHand.needs && !byHand.untrained,
      'any post can be marked as needing it, from the Posts tab', JSON.stringify(byHand));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- moving a post in the print order moves the others out of its way --------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'One', min: 1 }, { name: 'Two', min: 1 }, { name: 'Three', min: 1 },
              { name: 'Four', min: 1 }, { name: 'Five', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T' }],
    }),
  }, async (page, pageErrors) => {
    const listing = () => page.evaluate((s) =>
      orderedPosts(s).map((p) => postOrder(p, s) + ' ' + p.name), shiftId);

    t.softEq((await listing()).join(', '), '1 One, 2 Two, 3 Three, 4 Four, 5 Five',
      'the posts start in a plain sequence');

    // Five goes to 2: it lands on 2 and everything from there is pushed down one.
    await page.evaluate((s) => {
      editPostOrder(state.posts.find((p) => p.name === 'Five').id, s, 2);
    }, shiftId);
    t.softEq((await listing()).join(', '), '1 One, 2 Five, 3 Two, 4 Three, 5 Four',
      'moving a post to 2 puts it at 2 and pushes the rest down');

    const nums = await page.evaluate((s) => orderedPosts(s).map((p) => postOrder(p, s)), shiftId);
    t.softEq(new Set(nums).size, nums.length,
      'no two posts are left sharing a number', JSON.stringify(nums));
    t.softEq(nums.join(','), '1,2,3,4,5',
      'and the numbers stay a clean run with no holes', JSON.stringify(nums));

    // The number a supervisor types is a position, so past the end means last.
    await page.evaluate((s) => {
      editPostOrder(state.posts.find((p) => p.name === 'One').id, s, 99);
    }, shiftId);
    const after = await listing();
    t.soft(/^5 One$/.test(after[after.length - 1]),
      'a number past the end puts the post last rather than leaving a hole', after.join(', '));

    // Only the shift being edited is renumbered -- ordering is per shift.
    const other = await page.evaluate(() => {
      const second = state.shifts[1];
      return second ? orderedPosts(second.id).map((p) => p.name) : null;
    });
    t.soft(other === null || other.length === 5, 'the other shift still has every post', String(other));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it holds after a save and reload -------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'One', min: 1 }, { name: 'Two', min: 1 }, { name: 'Three', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T' }],
    }),
  }, async (page, pageErrors) => {
    const kept = await page.evaluate(async (s) => {
      editPostOrder(state.posts.find((p) => p.name === 'Three').id, s, 1);
      await saveState();
      const stored = JSON.parse(localStorage.getItem('sm_state'));
      const back = validate(stored);
      return back.posts.slice()
        .sort((a, b) => (a.order[s] || 0) - (b.order[s] || 0))
        .map((p) => (p.order[s] || 0) + ' ' + p.name);
    }, shiftId);
    t.softEq(kept.join(', '), '1 Three, 2 One, 3 Two',
      'the order a supervisor set is what comes back off disk', kept.join(', '));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
