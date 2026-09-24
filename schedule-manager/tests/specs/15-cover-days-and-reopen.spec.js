'use strict';
// Two things, both about a post that is not held by one person all week.
//
// **Regular cover.** A post's holder works five days and is off two, and the same deputy covers
// those two every week. That is a standing arrangement, not a daily move -- writing it in as a
// move every Monday and Tuesday is the data entry this app exists to remove, and a move that has
// to be remembered is one that eventually is not.
//
// **Putting a closed post back.** Closing a post is two different things wearing the same face:
// a zero typed on the daily screen is an override for that day, a zero on the Posts tab is the
// standing minimum. The daily zero wins, so changing the standing minimum afterwards did
// nothing -- and a closed post leaves the board, taking the box you would type into with it.
// The app said "reopen it on the Posts tab", which was the one thing that did not work.

const { withApp, seed } = require('../lib');

exports.name = 'a post can be covered on set weekdays, and a closed post can be put back';

// 2026-08-10 Mon .. 2026-08-16 Sun.
const MON = '2026-08-10', TUE = '2026-08-11', WED = '2026-08-12';

exports.run = async (base, t) => {
  // ---- the arrangement Michael described --------------------------------------------------
  // He is off M/T and holds E5 the rest of the week. RELIEF works those days and covers E5.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Rover', min: 1 }],
      deputies: [
        { name: 'HOLDER', group: 'M/T', post: 'E5' },
        { name: 'RELIEF', group: 'S/S', post: 'Rover' },
      ],
    }),
  }, async (page, pageErrors) => {
    // Before the arrangement is set: E5 is empty on the Monday.
    const before = await page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const e5 = day.byPost.find((b) => b.post.name === 'E5');
      return { filled: e5.filled, gap: e5.gap };
    }, MON);
    t.soft(before.gap === 1, 'E5 is short on the holder\'s day off until somebody covers it',
      JSON.stringify(before));

    await page.evaluate(() => {
      const relief = state.deputies.find((d) => d.name === 'RELIEF');
      const e5 = state.posts.find((p) => p.name === 'E5');
      relief.standingByDay = { 1: e5.id, 2: e5.id };   // Monday and Tuesday
      saveState();
    });

    const onDay = (date) => page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const w = day.working.find((x) => x.dep.name === 'RELIEF');
      const e5 = day.byPost.find((b) => b.post.name === 'E5');
      return {
        relief: w ? (w.postId ? postName(w.postId) : 'no post') : 'not working',
        moved: w ? !!w.moved : null,
        e5Filled: e5.filled, e5Gap: e5.gap,
      };
    }, date);

    const mon = await onDay(MON);
    t.softEq(mon.relief, 'E5', 'on Monday the relief deputy stands the post they cover');
    t.soft(mon.e5Gap === 0, 'so E5 is covered on the holder\'s day off', JSON.stringify(mon));
    t.soft(mon.moved === false,
      'and it reads as where they stand, not as a move -- nobody had to place them',
      JSON.stringify(mon));

    const tue = await onDay(TUE);
    t.softEq(tue.relief, 'E5', 'Tuesday too');

    const wed = await onDay(WED);
    t.softEq(wed.relief, 'Rover', 'and the rest of the week they are back on their own post');

    // The holder is unaffected: it is their post on the days they work.
    const holderWed = await page.evaluate((d) => {
      const w = buildDay(d, state.shifts[0].id).working.find((x) => x.dep.name === 'HOLDER');
      return w ? postName(w.postId) : 'not working';
    }, WED);
    t.softEq(holderWed, 'E5', 'the regular holder still has it on the days they are in');

    // It repeats. A move would not.
    const nextMon = await onDay('2026-08-17');
    t.softEq(nextMon.relief, 'E5', 'and it repeats the following week without being re-entered');

    // A move for the day still wins over it.
    await page.evaluate((d) => {
      const relief = state.deputies.find((x) => x.name === 'RELIEF');
      dayRecord(d, true).moves[relief.id] = state.posts.find((p) => p.name === 'Rover').id;
      saveState();
    }, MON);
    const moved = await onDay(MON);
    t.softEq(moved.relief, 'Rover', 'a move for the day still beats the standing arrangement');
    t.soft(moved.moved === true, 'and is flagged as a move');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the cover deputy who has no post of their own -----------------------------------------
  // The commoner shape. A cover deputy does not hold a post and get days off it: their whole
  // week is other people's days off, a different post each day. Nothing about that should need
  // a standing post to hang off.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'D3', min: 1 }, { name: 'Booking', min: 1 }],
      deputies: [
        { name: 'HOLDER_E5', group: 'M/T', post: 'E5' },     // off Mon, Tue
        { name: 'HOLDER_D3', group: 'W/R', post: 'D3' },     // off Wed, Thu
        { name: 'HOLDER_BK', group: 'F/S', post: 'Booking' }, // off Fri, Sat
        { name: 'COVER', group: 'S/S' },                      // off Sat, Sun. No post at all.
      ],
    }),
  }, async (page) => {
    await page.evaluate(() => {
      const id = (n) => state.posts.find((p) => p.name === n).id;
      const cover = state.deputies.find((d) => d.name === 'COVER');
      // Monday and Tuesday on E5, Wednesday and Thursday on D3, Friday on Booking.
      cover.standingByDay = { 1: id('E5'), 2: id('E5'), 3: id('D3'), 4: id('D3'), 5: id('Booking') };
      saveState();
    });

    const where = (date) => page.evaluate((d) => {
      const day = buildDay(d, state.shifts[0].id);
      const w = day.working.find((x) => x.dep.name === 'COVER');
      return {
        cover: w ? (w.postId ? postName(w.postId) : 'no post') : 'not working',
        gaps: day.gaps.map((g) => g.post.name),
      };
    }, date);

    const mon = await where('2026-08-10');
    t.softEq(mon.cover, 'E5', 'Monday: covering the E5 holder\'s day off');
    const tue = await where('2026-08-11');
    t.softEq(tue.cover, 'E5', 'Tuesday: the same');
    const wed = await where('2026-08-12');
    t.softEq(wed.cover, 'D3', 'Wednesday: moved on to cover the D3 holder');
    const thu = await where('2026-08-13');
    t.softEq(thu.cover, 'D3', 'Thursday: still there');
    const fri = await where('2026-08-14');
    t.softEq(fri.cover, 'Booking', 'Friday: on to Booking');

    // The point of the whole arrangement: nothing is ever short.
    ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14'].forEach(async () => {});
    const allGaps = [];
    for (const d of ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14']) {
      const r = await where(d);
      allGaps.push(d.slice(8) + ':' + (r.gaps.join('/') || 'none'));
    }
    t.soft(allGaps.every((x) => x.endsWith('none')),
      'and no post is short on any day of the week -- every day off is covered',
      allGaps.join('  '));

    // They have no post of their own, so the weekend they work nothing is set is a real gap in
    // their own week rather than a silent fallback to somewhere.
    const sun = await where('2026-08-16');
    t.softEq(sun.cover, 'not working', 'and their own days off are still their own');
  });

  // ---- the week, read post by post -------------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [
        { name: 'HOLDER', group: 'M/T', post: 'E5' },
        { name: 'COVER', group: 'S/S' },
      ],
    }),
  }, async (page) => {
    await page.evaluate(() => {
      const e5 = state.posts.find((p) => p.name === 'E5').id;
      state.deputies.find((d) => d.name === 'COVER').standingByDay = { 1: e5, 2: e5 };
      saveState();
      showTab('roster');
    });
    await page.waitForTimeout(250);

    const row = await page.evaluate(() => {
      const tr = Array.from(document.querySelectorAll('#standingTable tbody tr'))
        .find((r) => /E5/.test(r.cells[0].textContent));
      return tr ? Array.from(tr.cells).map((c) => c.textContent.trim()) : null;
    });
    t.soft(!!row, 'the weekly grid has a row for the post');
    // Post, Mon, Tue, Wed, Thu, Fri, Sat, Sun
    t.soft((row[1] || '').includes('COVER'), 'Monday shows who covers it', row && row.join(' | '));
    t.soft((row[2] || '').includes('COVER'), 'Tuesday too', row && row.join(' | '));
    t.soft((row[3] || '').includes('HOLDER'), 'Wednesday shows the regular holder back',
      row && row.join(' | '));
    t.soft(!(row[1] || '').includes('HOLDER'),
      'and the holder is not shown on the days they are off', row && row.join(' | '));
    t.soft(!/\d\/\d/.test((row[1] || '') + (row[2] || '') + (row[3] || '')),
      'no day of the week reads as short, because every day is covered', row && row.join(' | '));
  });

  // ---- it survives being saved and loaded --------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Rover', min: 1 }],
      deputies: [{ name: 'RELIEF', group: 'S/S', post: 'Rover' }],
    }),
  }, async (page) => {
    const kept = await page.evaluate(async () => {
      const relief = state.deputies[0];
      const e5 = state.posts.find((p) => p.name === 'E5');
      relief.standingByDay = { 1: e5.id, 2: 'a post that does not exist' };
      // saveState writes through a queue and hands back a promise, so the read below has to
      // wait for it. Call sites in the app do not await it; this spec is about what lands on
      // disk, so it does.
      await saveState();
      const back = validate(JSON.parse(localStorage.getItem('sm_state')));
      const d = back.deputies.find((x) => x.name === 'RELIEF');
      return { keys: Object.keys(d.standingByDay), monday: postName(d.standingByDay['1']) };
    });
    t.soft(kept.keys.join(',') === '1', 'a cover day pointing at a deleted post is dropped',
      kept.keys.join(','));
    t.softEq(kept.monday, 'E5', 'and the real one survives the save');
  });

  // ---- a closed post can be put back -------------------------------------------------------
  // ALPHA is deliberately not on E5: the app refuses to set a minimum below the people already
  // standing the post, and that refusal is a modal, which would hang this spec rather than fail it.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'S/S' }],
    }),
  }, async (page) => {
    const look = () => page.evaluate((d) => {
      const p = state.posts.find((x) => x.name === 'E5');
      return {
        standing: p.min[state.shifts[0].id],
        /* Asked through the app's own reader. The override moved to a per-company key -- three
           companies share one post list, and a single key per post meant closing a post for A
           Company for the day closed it for B and C as well. */
        override: dailyMinOverride(state.days[d] || {}, state.shifts[0].id, p.id),
        open: postIsOpen(p, d, state.shifts[0].id),
      };
    }, WED);

    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    await page.evaluate(() => setDailyMin(state.posts[0].id, 0));
    await page.waitForTimeout(200);

    const shut = await look();
    t.soft(shut.open === false, 'zeroing it on the daily screen takes it off the board');
    t.soft(shut.override === 0, 'as an override for that day', JSON.stringify(shut));

    // The route the app used to recommend, which did nothing.
    await page.evaluate(() => editPostMin(state.posts[0].id, state.shifts[0].id, 2));
    const stillShut = await look();
    t.soft(stillShut.open === false,
      'the standing minimum alone cannot reopen it -- the day override wins, which is the bug',
      JSON.stringify(stillShut));

    // The Posts tab has to say so rather than showing a 2 for a post that is closed.
    await page.evaluate(() => showTab('posts'));
    await page.waitForTimeout(200);
    const postsTab = await page.evaluate(() =>
      document.getElementById('pane-posts').textContent.replace(/\s+/g, ' '));
    t.soft(/closed today/i.test(postsTab),
      'the Posts tab says the post is closed today', postsTab.slice(0, 200));
    t.soft(/Reopen/.test(postsTab), 'and offers to put it back', postsTab.slice(0, 200));

    await page.evaluate(() => reopenPost(state.posts[0].id));
    await page.waitForTimeout(200);
    const back = await look();
    t.soft(back.open === true, 'pressing Reopen puts it back on the board', JSON.stringify(back));
    t.soft(back.override === undefined, 'by clearing the day override', JSON.stringify(back));
    t.softEq(back.standing, 2, 'and leaves the standing minimum where it was set');

    // Pressing it again is harmless.
    await page.evaluate(() => reopenPost(state.posts[0].id));
    const again = await look();
    t.soft(again.open === true, 'and pressing it twice does no harm', JSON.stringify(again));
  });

  // ---- a post closed on the standing roster reopens too --------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 0 }],
      deputies: [{ name: 'ALPHA', group: 'S/S' }],
    }),
  }, async (page) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); }, WED);
    await page.waitForTimeout(150);
    const listed = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#pane-today details .pick')).map((b) => ({
        name: b.textContent.trim(), pressable: b.tagName === 'BUTTON',
      })));
    t.soft(listed.length === 1 && listed[0].name === 'E5',
      'a post with a standing minimum of zero is listed as inactive', JSON.stringify(listed));
    t.soft(listed[0] && listed[0].pressable,
      'and it is something you can press, not a label you cannot act on',
      JSON.stringify(listed));

    await page.evaluate(() => reopenPost(state.posts[0].id));
    const back = await page.evaluate((d) =>
      postIsOpen(state.posts[0], d, state.shifts[0].id), WED);
    t.soft(back === true, 'pressing it lifts the standing zero as well', String(back));
  });

  // ---- closing a post for one company's day leaves the others alone ------------------------------
  await withApp(base, {
    init: seed({
      shifts: ['A Company', 'B Company'],
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'S/S' }],
    }),
  }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      current.date = d;
      current.shiftId = state.shifts[0].id;
      showTab('today');
      await setDailyMin(state.posts[0].id, 0);
      const p = state.posts[0];
      return { a: postIsOpen(p, d, state.shifts[0].id), b: postIsOpen(p, d, state.shifts[1].id) };
    }, WED);
    t.soft(out.a === false, 'zeroing E5 on A Company\'s day closes it for A Company');
    t.soft(out.b === true,
      'and B Company still has it open -- one post list, three companies, and a day\'s change '
      + 'for one of them used to reach all three', JSON.stringify(out));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
