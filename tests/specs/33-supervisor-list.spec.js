'use strict';
// "The start of shift supervisor list needs to be changed so you can easily move supervisors to
//  different shifts, or if new ones are promoted, or if some decide to step down."
//
// The list was a constant in the file. Every one of those three things -- and they are the only
// three that ever happen to it -- meant editing the source and reissuing the app to every post
// on the share. So in practice it went stale, and a stale list is worse than no list: a deputy
// ticking "Sgt. Moore, B Company" at the start of a shift he moved off six weeks ago is putting
// something wrong in the book with the app's help.
//
// The shipped list stays as the starting point. Edits sit on top of it in storage, so they ride
// the handoff and the backups like everything else, and RESET always has something true to go
// back to.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

const find = (page, name) => page.evaluate((n) => {
  const i = SUPERVISORS.findIndex((s) => s.n === n);
  return i === -1 ? null : { i, s: SUPERVISORS[i] };
}, name);

const events = (page) => page.evaluate(() =>
  log.filter((e) => e.type === 'event').map((e) => e.text));

const stored = (page) => page.evaluate(() => {
  const raw = localStorage.getItem('jail_supervisors');
  return raw ? JSON.parse(raw) : null;
});

exports.name = 'the supervisor list, which changes without the app changing';

exports.run = async (base, t) => {
  // ---- It has to be on top of the thing that opened it ----------------------------------------
  // "You can't access the move list -- it pops up right behind the sergeant list."
  //
  // The editor is reached from the Start of Shift box, and every full-screen overlay in this app
  // shares one z-index. With equal z-index the later element in the document paints on top, and
  // the editor is written before the Start of Shift box -- so pressing EDIT LIST opened it
  // behind the box that opened it. The prompt on top of that then looked like it was buried too.
  //
  // Three layers, and the order is the order they were opened in.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    // The boot curtain sits at 9999 for the first 700ms and would answer the hit-test instead
    // of the prompt. Waiting for it is not a workaround: the thing under test is what a deputy
    // touches on a running app, and on a running app the curtain is gone.
    await page.waitForFunction(() => {
      const l = document.getElementById('loadingOverlay');
      return !l || getComputedStyle(l).display === 'none';
    }, null, { timeout: 10000 });

    const layers = await page.evaluate(async () => {
      const z = (id) => {
        const el = document.getElementById(id);
        const v = getComputedStyle(el).zIndex;
        return { open: el.classList.contains('open'), z: v === 'auto' ? 0 : Number(v) };
      };
      openShiftStart({ skipFolderGate: true });
      openSupEditor();
      const i = SUPERVISORS.findIndex((s) => s.n === 'Sgt. Jonathan Moore');
      moveSupervisor(i);                                  // not awaited: leave the prompt up
      await new Promise((r) => setTimeout(r, 200));

      // What a finger actually lands on in the middle of the prompt.
      const box = document.querySelector('#modalOverlay .modal-box')
        || document.getElementById('modalOverlay').firstElementChild;
      const r = box.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const chain = []; let n = hit;
      while (n && n !== document.body) { chain.push(n.id || n.className || n.tagName); n = n.parentElement; }

      return { shift: z('shiftOpenOverlay'), sup: z('supEditOverlay'), modal: z('modalOverlay'),
               chain, onScreen: r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0 };
    });

    t.soft(layers.shift.open && layers.sup.open, 'both boxes are up at once');
    t.soft(layers.sup.z > layers.shift.z,
      'the supervisor list sits above the Start of Shift box that opened it',
      JSON.stringify({ sup: layers.sup.z, shift: layers.shift.z }));
    t.soft(layers.modal.z > layers.sup.z,
      'and the prompt sits above the supervisor list, because it is the thing being answered',
      JSON.stringify({ modal: layers.modal.z, sup: layers.sup.z }));
    t.soft(layers.chain[0] && /modal/i.test(layers.chain.join(' ')),
      'so a finger in the middle of the prompt lands on the prompt', JSON.stringify(layers.chain));
    t.soft(layers.onScreen, 'and the prompt is fully on the screen rather than half off it');

    // Shutting the editor must put the lift back, or the next overlay inherits it.
    const after = await page.evaluate(() => {
      resolveModal(null);
      closeSupEditor();
      const el = document.getElementById('supEditOverlay');
      return { open: el.classList.contains('open'), stacked: el.classList.contains('stacked') };
    });
    t.soft(!after.open && !after.stacked,
      'closing it drops the lift as well as the box', JSON.stringify(after));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Opened on its own it needs no lift -- a permanent raise would only move the same collision
  // to whatever overlay is added next.
  await withApp(base, { init: seeded() }, async (page) => {
    const solo = await page.evaluate(() => {
      openSupEditor();
      return document.getElementById('supEditOverlay').classList.contains('stacked');
    });
    t.soft(!solo, 'nothing is lifted when there is nothing to be lifted above');
  });

  // ---- Moving somebody to another company -----------------------------------------------------
  // The common one. A sergeant moves from B Company to C and the board changes on Monday.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const before = await find(page, 'Sgt. Jonathan Moore');
    t.soft(before && before.s.g === 'B Company (2nd)', 'Moore starts on B Company',
      JSON.stringify(before && before.s));

    const after = await page.evaluate(async (i) => {
      appSelect = async () => 'C Company (3rd)';
      appConfirm = async () => true;                 // yes, still at JAK
      await moveSupervisor(i);
      return SUPERVISORS.find((s) => s.n === 'Sgt. Jonathan Moore');
    }, before.i);

    t.eq(after.g, 'C Company (3rd)', 'and moves to C Company');
    t.eq(after.f, 'JAK', 'without changing facility when he has not changed facility');
    t.eq(after.b, 'S-68', 'keeping his badge');
    t.soft(/SUPERVISOR LIST: Sgt. Jonathan Moore S-68 moved from JAK B Company \(2nd\) to JAK C Company \(3rd\)/
      .test((await events(page)).join('|')),
      'the move is written down, from and to', (await events(page)).slice(-1)[0]);

    // It has to survive the app being closed, or it is not a fix.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof SUPERVISORS !== 'undefined');
    const kept = await find(page, 'Sgt. Jonathan Moore');
    t.eq(kept.s.g, 'C Company (3rd)', 'and it is still true after the app is closed and reopened');

    // And the start-of-shift tick list is what actually gets read, so it has to follow.
    const grouped = await page.evaluate(() => {
      document.getElementById('soSups').innerHTML = shiftSupChecks([]);
      const boxes = Array.from(document.querySelectorAll('#soSups input[type=checkbox]'));
      const idx = boxes.findIndex((b) => /Jonathan Moore/.test(b.getAttribute('data-sup')));
      // Walk back to the heading above him.
      let el = boxes[idx].closest('label').previousElementSibling, head = '';
      while (el && !head) { if (/COMPANY|ADMIN|SERVICES|CLASSIF/.test(el.textContent)) head = el.textContent; el = el.previousElementSibling; }
      return head.trim();
    });
    t.soft(/C COMPANY/.test(grouped),
      'and the start-of-shift list has him under C Company, which is the whole point', grouped);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Moving facility as well -- Pike supervisors pick up overtime here, and people transfer.
  await withApp(base, { init: seeded() }, async (page) => {
    const before = await find(page, 'Sgt. Cory Oakley');
    const after = await page.evaluate(async (i) => {
      appSelect = async () => 'A Company (1st)';
      appConfirm = async () => false;               // no, moved to the other facility
      await moveSupervisor(i);
      return SUPERVISORS.find((s) => s.n === 'Sgt. Cory Oakley');
    }, before.i);
    t.eq(after.f, 'PIKE', 'somebody who transfers facility goes across');
    t.eq(after.g, 'A Company (1st)', 'and onto the company picked');
  });

  // ---- A new promotion ------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      const prompts = ['Sgt. Marcus Webb', 'S-160', 'M/T'];
      let p = 0, sel = 0;
      appPrompt = async () => prompts[p++];
      appSelect = async () => ['JAK', 'B Company (2nd)'][sel++];
      appAlert = async () => {};
      await addSupervisor();
      return SUPERVISORS.find((s) => s.n === 'Sgt. Marcus Webb');
    });
    t.soft(!!out, 'a newly promoted sergeant can be put on the list', JSON.stringify(out));
    t.eq(out.b, 'S-160', 'with a badge');
    t.eq(out.o, 'M/T', 'and days off, upper-cased the way the board writes them');
    t.eq(out.g, 'B Company (2nd)', 'on the company picked');

    t.soft(/SUPERVISOR LIST: Sgt. Marcus Webb S-160 added to JAK B Company \(2nd\)/
      .test((await events(page)).join('|')), 'and it goes on the log',
      (await events(page)).slice(-1)[0]);

    // He is now tickable at the start of a shift, which is the only reason to add him.
    const onList = await page.evaluate(() => {
      document.getElementById('soSups').innerHTML = shiftSupChecks([]);
      return Array.from(document.querySelectorAll('#soSups input[type=checkbox]'))
        .some((b) => /Marcus Webb S-160/.test(b.getAttribute('data-sup')));
    });
    t.soft(onList, 'and he appears on the start-of-shift list');

    // Adding somebody already on is a move, not a second row on the board.
    const dup = await page.evaluate(async () => {
      const prompts = ['Sgt. Marcus Webb', 'S-160', 'F/S'];
      let p = 0, sel = 0;
      appPrompt = async () => prompts[p++];
      appSelect = async () => ['JAK', 'C Company (3rd)'][sel++];
      window.__said = '';
      appAlert = async (m) => { window.__said = m; };
      await addSupervisor();
      return { said: window.__said,
               count: SUPERVISORS.filter((s) => s.n === 'Sgt. Marcus Webb').length };
    });
    t.eq(dup.count, 1, 'the same person is not added twice');
    t.soft(/already on the list/.test(dup.said), 'and the deputy is told why', dup.said);
    t.soft(/MOVE/.test(dup.said), 'and pointed at the thing that does what they meant', dup.said);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Stepping down ----------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const before = await find(page, 'Sgt. Roy Lyons');
    const out = await page.evaluate(async (i) => {
      appConfirm = async (m) => { window.__asked = m; return true; };
      await removeSupervisor(i);
      return { asked: window.__asked,
               gone: !SUPERVISORS.some((s) => s.n === 'Sgt. Roy Lyons'),
               total: SUPERVISORS.length };
    }, before.i);
    t.soft(out.gone, 'somebody who steps down comes off the list');
    t.soft(/already logged with their name on it is not touched/.test(out.asked),
      'and the app says plainly that old log entries are left alone -- taking somebody off a ' +
      'list is not rewriting what happened on a shift', out.asked);
    t.soft(/SUPERVISOR LIST: Sgt. Roy Lyons S-16 taken off the list/.test((await events(page)).join('|')),
      'and it is recorded');

    // Saying no leaves them exactly where they were.
    const stay = await page.evaluate(async () => {
      const i = SUPERVISORS.findIndex((s) => s.n === 'Sgt. Ryan Osborn');
      appConfirm = async () => false;
      await removeSupervisor(i);
      return SUPERVISORS.some((s) => s.n === 'Sgt. Ryan Osborn');
    });
    t.soft(stay, 'and answering "leave them on" does exactly that');
  });

  // ---- The built-in list stays underneath -------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const out = await page.evaluate(async () => {
      const startedWith = SUPERVISORS.length;
      const i = SUPERVISORS.findIndex((s) => s.n === 'Sgt. Roy Lyons');
      appConfirm = async () => true;
      await removeSupervisor(i);
      const afterRemove = SUPERVISORS.length;
      await resetSupervisors();
      return { startedWith, afterRemove, afterReset: SUPERVISORS.length,
               builtIn: BUILT_IN_SUPERVISORS.length,
               back: SUPERVISORS.some((s) => s.n === 'Sgt. Roy Lyons') };
    });
    t.soft(out.afterRemove === out.startedWith - 1, 'the removal happened');
    t.eq(out.afterReset, out.builtIn, 'reset puts the shipped list back');
    t.soft(out.back, 'including the person who was taken off');
    t.soft(/SUPERVISOR LIST: reset to the built-in list/.test((await events(page)).join('|')),
      'and says so on the log');
  });

  // ---- It rides the handoff, and survives a damaged file -----------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await page.evaluate(async () => {
      appSelect = async () => 'C Company (3rd)';
      appConfirm = async () => true;
      await moveSupervisor(SUPERVISORS.findIndex((s) => s.n === 'Sgt. Jonathan Moore'));
    });
    const saved = await stored(page);
    t.soft(Array.isArray(saved) && saved.length > 40,
      'the edited list is written to storage, so it goes with the handoff and the backups',
      String(saved && saved.length));

    // A file that arrives damaged must not leave a post with nothing to tick at shift start.
    for (const [bad, why] of [
      ['not json at all', 'nonsense'],
      ['[]', 'an empty list'],
      ['[{"nope":1}]', 'entries with no name'],
      ['{"a":1}', 'the wrong shape entirely'],
    ]) {
      const n = await page.evaluate((v) => {
        localStorage.setItem('jail_supervisors', v);
        loadSupervisors();
        return SUPERVISORS.length;
      }, bad);
      t.soft(n > 40, `${why} falls back to the built-in list rather than an empty one`, String(n));
    }
  });
};
