'use strict';
// A dialog stops everything until it is dismissed, so it has to be worth stopping for. "You
// cannot do that" never is.
//
// The daily board used to put an Assign button on every short post and then answer the press
// with a box saying "Nobody available". On a normal day nobody IS free -- everybody working is
// already in their own post -- so that was every short post on the board. Working down the gaps,
// which is the whole job, meant dismissing a dialog at every one of them.
//
// So: a post only offers Assign when somebody could actually take it, and a refusal is said
// without a dialog. Dialogs are kept for questions and for things that have to be acknowledged.

const { withApp, seed, dayOf } = require('../lib');

// Everybody working is in their own post and nobody is spare -- the ordinary day.
const nobodyFree = seed({
  posts: [{ name: 'E5', min: 2 }, { name: 'Booking', min: 2 }, { name: 'Kitchen', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'E5' },
    { name: 'BRAVO', group: 'T/W', post: 'Booking' },
    { name: 'CHARLIE', group: 'M/T', post: 'Kitchen' },
  ],
});

const dialogWatch = `
  window.__dialogs = [];
  document.addEventListener('DOMContentLoaded', () => {
    const ov = document.getElementById('modalOverlay');
    new MutationObserver(() => {
      if (ov.classList.contains('open')) {
        window.__dialogs.push(document.getElementById('modalTitle').textContent);
      }
    }).observe(ov, { attributes: true, attributeFilter: ['class'] });
  });
`;

exports.name = 'the daily board does not answer a press with a box that has to be dismissed';

exports.run = async (base, t) => {
  // ---- short posts with nobody free do not invite a press ---------------------------------
  await withApp(base, { init: nobodyFree + dialogWatch }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });

    const board = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('#pane-today .post').forEach((el) => {
        const hd = el.querySelector('header.noprint');
        out.push({
          name: el.querySelector('.name').textContent,
          assignable: hd.classList.contains('assignable'),
          says: hd.textContent.replace(/\s+/g, ' ').trim(),
        });
      });
      return out;
    });

    const e5 = board.find((b) => b.name === 'E5');
    const booking = board.find((b) => b.name === 'Booking');
    t.soft(e5 && e5.says.indexOf('short') >= 0, 'a short post still says it is short', e5 && e5.says);
    t.soft(e5 && !e5.assignable,
      'but it does not offer Assign when nobody working today is free for it', e5 && e5.says);
    t.soft(e5 && /nobody free/i.test(e5.says),
      'it says why on the post itself, where it can be read without pressing anything',
      e5 && e5.says);
    t.soft(booking && !booking.assignable, 'the same for every other short post',
      booking && booking.says);

    // The point of all this: pressing your way down the board opens nothing.
    const opened = await page.evaluate(async () => {
      const heads = Array.from(document.querySelectorAll('#pane-today .post header.noprint'));
      for (const hd of heads) { hd.click(); await new Promise((r) => setTimeout(r, 40)); }
      return { count: heads.length, dialogs: window.__dialogs.slice() };
    });
    t.soft(opened.count > 0, 'there are posts on the board to press', 'got ' + opened.count);
    t.softEq(opened.dialogs.length, 0,
      'pressing every post on the board opens no dialogs at all', JSON.stringify(opened.dialogs));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it still offers Assign the moment somebody is free -----------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 2 }, { name: 'Booking', min: 1 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'E5' },
        { name: 'BRAVO', group: 'M/T' },   // no standing post -- the floater
      ],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });
    const assignable = await page.evaluate(() => Array.from(
      document.querySelectorAll('#pane-today .post')).filter((el) =>
        el.querySelector('header.noprint').classList.contains('assignable'))
      .map((el) => el.querySelector('.name').textContent));
    t.soft(assignable.indexOf('Booking') >= 0,
      'a post somebody free can work still offers Assign', assignable.join(','));

    // And the press does the work rather than refusing it.
    await page.evaluate(() => { askAssignPost(state.posts.find((p) => p.name === 'Booking').id); });
    await page.waitForFunction(() => document.getElementById('modalOverlay').classList.contains('open'));
    // The dialog hands focus to its field in a requestAnimationFrame; typing before that lands
    // goes to the page behind it.
    await page.waitForFunction(() => document.activeElement.id === 'assignPostName');
    await page.evaluate(() => { document.getElementById('assignPostName').value = 'BRAVO'; });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);

    const day = await dayOf(page, '2026-08-12');
    const bravo = day.working.find((w) => w.name === 'BRAVO');
    t.softEq(bravo && bravo.post, 'Booking', 'and the deputy lands on the post');
    t.softEq(await page.evaluate(() => document.getElementById('modalOverlay').classList.contains('open')),
      false, 'with no box left behind to dismiss');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a refusal is said without stopping the work ----------------------------------------
  await withApp(base, { init: nobodyFree + dialogWatch }, async (page, pageErrors) => {
    await page.evaluate(() => { current.date = '2026-08-12'; showTab('today'); renderAll(); });

    // Kitchen is full. Putting somebody else there has to be refused -- but not with a dialog.
    await page.evaluate(async () => {
      const kitchen = state.posts.find((p) => p.name === 'Kitchen').id;
      const alpha = state.deputies.find((d) => d.name === 'ALPHA').id;
      await setTodayPost(alpha, kitchen);
    });
    await page.waitForTimeout(80);

    const said = await page.evaluate(() => ({
      text: document.getElementById('notice').textContent,
      shown: document.getElementById('notice').classList.contains('show'),
      dialogs: window.__dialogs.slice(),
      blocked: document.getElementById('modalOverlay').classList.contains('open'),
    }));
    t.soft(/kitchen/i.test(said.text) && /full/i.test(said.text),
      'the refusal names the post and says what is wrong', said.text);
    t.soft(said.shown, 'and it is on the screen where it will be read');
    t.softEq(said.dialogs.length, 0, 'without opening a dialog', JSON.stringify(said.dialogs));
    t.soft(!said.blocked, 'so nothing has to be dismissed before the next thing');

    const day = await dayOf(page, '2026-08-12');
    const alpha = day.working.find((w) => w.name === 'ALPHA');
    t.softEq(alpha && alpha.post, 'E5', 'and the refusal actually refused -- they did not move');

    // It goes away on its own. A message that stays becomes furniture and stops being read.
    const clears = await page.evaluate(() => new Promise((res) => {
      setTimeout(() => res(document.getElementById('notice').classList.contains('show')), 5400);
    }));
    t.soft(!clears, 'and it takes itself away rather than sitting there');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the things that DO have to be acknowledged are still dialogs ------------------------
  await withApp(base, { init: nobodyFree + dialogWatch }, async (page, pageErrors) => {
    await page.evaluate(() => {
      const p = state.posts.find((x) => x.name === 'Kitchen');
      removePost(p.id);
    });
    await page.waitForTimeout(150);
    const still = await page.evaluate(() => ({
      open: document.getElementById('modalOverlay').classList.contains('open'),
      title: document.getElementById('modalTitle').textContent,
    }));
    t.soft(still.open, 'removing a post still asks first -- that one is a question', still.title);
    t.soft(/remove/i.test(still.title), 'and asks it by name', still.title);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- nothing is left calling alertBox for a plain refusal --------------------------------
  await withApp(base, { init: nobodyFree }, async (page) => {
    const leftovers = await page.evaluate(() => {
      const src = Array.from(document.querySelectorAll('script')).map((s) => s.textContent).join('\n');
      const refusals = [
        'Post is already full', 'Nobody available', 'Training required', 'Regular day off',
        'Supervisor coverage only', 'Trainee follows trainer', 'Post is inactive',
        'Already on another shift', 'Standing post is full', 'Overtime not allowed',
      ];
      return refusals.filter((r) => src.indexOf("alertBox('" + r) >= 0);
    });
    t.softEq(leftovers.length, 0,
      'every plain refusal says it without a dialog', leftovers.join(', '));
  });
};
