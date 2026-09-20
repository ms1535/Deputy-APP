'use strict';
// Two things found by making a test post on the layout page and then trying to undo it.
//
// Taking the box off the form left the post on the Posts list with the deputy still scheduled to
// it -- on Today, counted as working, printing nowhere. A form box and a post are separate things
// and should be; but the person who has just removed the box is the person to ask about the post,
// and nobody was asking.
//
// And a post taken over a spare line, with its minimum set to nobody, printed its name beside an
// empty box. On this sheet an empty box means a post that needs somebody and has not got one --
// the opposite of what a minimum of zero means. Every other post on the form is crossed out for
// this; the spare lines had no such handling at all.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';

const roster = seed({
  posts: [{ name: 'Control Center', min: 1 }],
  deputies: [
    { name: 'MARLETTE', group: 'M/T', post: 'Control Center', certified: true },
    { name: 'ZALIPKSI', group: 'M/T' },
  ],
});

const answer = (page, label) => page.evaluate(async (want) => {
  const hit = Array.from(document.querySelectorAll('#modalActions button'))
    .find((b) => b.textContent.trim() === want);
  if (hit) hit.click();
  await new Promise((r) => setTimeout(r, 250));
  return !!hit;
}, label);

exports.name = 'taking a box off the layout does not leave a post behind with people on it';

exports.run = async (base, t) => {
  // ---- removing the box asks about the post, and can take it with it --------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const staged = await page.evaluate(async (d) => {
      current.date = d;
      setupOpen = true; applySetupMode();
      await refreshAdminPrintGroups(false);
      const g = (cachedAdminPrintGroups || [])
        .find((x) => /Male Programming/.test(x.label || ''));
      await createAndLinkPostFromWord('TEST ROVER', '', adminPrintGroupKey(g.label));
      const p = state.posts.find((x) => x.name === 'TEST ROVER');
      const dep = state.deputies.find((x) => x.name === 'ZALIPKSI');
      dayRecord(d, true).moves[dep.id] = p.id;
      saveState(); renderAll();
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 250));
      /* Open the box and press the button that takes it off the form. */
      pickAdminPrintBox(g.label);
      await new Promise((r) => setTimeout(r, 300));
      const off = Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => /Take this box off the form/.test(b.textContent));
      off.click();
      await new Promise((r) => setTimeout(r, 700));
      return {
        asked: (document.getElementById('modalTitle') || {}).textContent || '',
        body: ((document.getElementById('modalBody') || {}).textContent || '')
          .replace(/\s+/g, ' '),
      };
    }, DAY);

    t.soft(/TEST ROVER is still on the Posts list/.test(staged.asked),
      'removing the box asks about the post it was printing', staged.asked);
    t.soft(/ZALIPKSI/.test(staged.body) && /print nowhere/.test(staged.body),
      'and names who is on it and what happens to them', staged.body.slice(0, 200));

    /* Keeping it is a real answer -- the post may be wanted, with a box given later. */
    await answer(page, 'Cancel');
    const kept = await page.evaluate((d) => ({
      onPosts: state.posts.some((x) => x.name === 'TEST ROVER'),
      stillMoved: Object.values(dayRecord(d, false).moves || {}).length > 0,
    }), DAY);
    t.soft(kept.onPosts && kept.stillMoved,
      'saying no keeps the post and whoever is on it');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and saying yes takes the deputy off it too ----------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(async (d) => {
      current.date = d;
      setupOpen = true; applySetupMode();
      await refreshAdminPrintGroups(false);
      const g = (cachedAdminPrintGroups || [])
        .find((x) => /Male Programming/.test(x.label || ''));
      await createAndLinkPostFromWord('TEST ROVER', '', adminPrintGroupKey(g.label));
      const p = state.posts.find((x) => x.name === 'TEST ROVER');
      const dep = state.deputies.find((x) => x.name === 'ZALIPKSI');
      dayRecord(d, true).moves[dep.id] = p.id;
      saveState();
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 250));
      pickAdminPrintBox(g.label);
      await new Promise((r) => setTimeout(r, 300));
      Array.from(document.querySelectorAll('#modalActions button'))
        .find((b) => /Take this box off the form/.test(b.textContent)).click();
      await new Promise((r) => setTimeout(r, 700));
    }, DAY);
    await answer(page, 'Remove the post too');

    const gone = await page.evaluate((d) => {
      const day = buildDay(d, current.shiftId);
      return {
        onPosts: state.posts.some((x) => x.name === 'TEST ROVER'),
        onToday: day.byPost.some((b) => b.post.name === 'TEST ROVER'),
        movesLeft: Object.keys(dayRecord(d, false).moves || {}).length,
        zalipksiUnassigned: day.working.some((x) => x.dep.name === 'ZALIPKSI' && !x.postId),
      };
    }, DAY);
    t.soft(!gone.onPosts && !gone.onToday,
      'saying yes takes it off Posts and off Today, which is what removing it looked like it did '
      + 'all along');
    t.softEq(gone.movesLeft, 0,
      'and the deputy is not left scheduled to a post that no longer exists');
    t.soft(gone.zalipksiUnassigned,
      'they are back to being somebody the supervisor can place');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a spare-line post that needs nobody is crossed out --------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      current.date = d;
      await refreshAdminPrintGroups(false);
      const min = {};
      state.shifts.forEach((sh) => { min[sh.id] = 1; });
      const p = { id: uid('po'), name: 'TEST ROVER', area: '', certs: [], min, order: {},
        closed: false, days: [] };
      state.posts.push(p);
      adminPrintExtras()[extraKey(13, 0)] = p.id;
      saveState();
      const boxAt = async () => {
        renderAll();
        const doc = new DOMParser().parseFromString(new TextDecoder().decode(
          (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
          'application/xml');
        return Array.from(wordTableRows(doc)[13].children)
          .filter((n) => n.localName === 'tc').map((c) => (c.textContent || '').trim());
      };
      const needsOne = await boxAt();
      p.min[current.shiftId] = 0;
      saveState();
      const needsNobody = await boxAt();
      return { needsOne, needsNobody };
    }, DAY);

    t.softEq(out.needsOne[0], 'TEST ROVER', 'the spare line carries the post name');
    t.softEq(out.needsOne[1], '', 'and an empty box while it still needs somebody');
    t.softEq(out.needsNobody[1], 'XXXXXXXX',
      'a minimum of nobody crosses the box out, the same as every other post on the sheet -- an '
      + 'empty box here means a post that needs somebody and has not got one, which is the '
      + 'opposite of what it was saying', JSON.stringify(out.needsNobody));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
