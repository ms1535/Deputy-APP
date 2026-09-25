'use strict';
// Three ideas from other apps, asked for together:
//
// 1. UNDO (Gmail): after RETURNED, a tag off, a cell move, somebody off the roster, a request
//    marked done or a haircut request removed, a bar offers Undo for ten seconds. Undo puts back
//    exactly what was there and the log says so. Anything else changing meanwhile withdraws it.
// 2. THE TIME RING (Time Timer): the clock panel's edge shrinks as the round comes due, green to
//    amber to red, without making the panel any taller.
// 3. KEYBOARD: Space presses the round button, A presses Away From Desk -- never while typing or
//    with a question on screen, and a switch in Post Settings turns them off.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster', JSON.stringify([{ id: '0441001', cell: '1A', name: 'ALPHA, ANDREW', tags: ['SP'] }]));`;
const ready = (p) => p.waitForFunction(() => typeof window.toggleAccordion === 'function' && typeof undoLast === 'function', null, { timeout: 15000 });
const midShift = () => { lastRoundCompleteTime = new Date(Date.now() - 26 * 60000); deadline = Date.now() + 26 * 60000; intervalMinutes = 52; saveState(); tick(); };

exports.name = 'undo, the time ring, and keyboard shortcuts';

exports.run = async (base, t) => {
  // ---- 1. Undo ---------------------------------------------------------------------------------
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    await page.evaluate(midShift);
    await page.evaluate(() => {
      activeEscorts.push({ id: 5, name: 'ALPHA, ANDREW', cell: '1A', so: '0441001', destination: 'Court', timeOutMs: Date.now() - 3600000 });
      saveActiveEscorts();
      appDateTime = async () => '';           // "leave as-is if it's now"
    });
    await page.evaluate(() => returnEscort(5));
    const bar = await page.evaluate(() => ({ open: document.getElementById('undoBar').classList.contains('open'),
      text: document.getElementById('undoText').textContent, out: activeEscorts.length }));
    t.ok(bar.open && /Returned ALPHA, ANDREW from Court/.test(bar.text) && bar.out === 0,
      'RETURNED offers an Undo naming what was done', JSON.stringify(bar));
    await Promise.all([page.waitForNavigation(), page.click('#undoBtn')]);
    await ready(page);
    const after = await page.evaluate(() => ({ out: activeEscorts.length, line: log[log.length - 1].text }));
    t.eq(after.out, 1, 'Undo puts him back out');
    t.ok(/^UNDONE: RETURNED ALPHA, ANDREW FROM COURT$/.test(after.line), 'and the log says it was undone', after.line);

    // Something else changing in the ten seconds withdraws the offer.
    const refused = await page.evaluate(async () => {
      appDateTime = async () => '';
      const said = [];
      appAlert = async (m) => { said.push(m); };
      await returnEscort(activeEscorts[0].id);
      asks.push({ id: 99, what: 'grievance form', atMs: Date.now() }); saveAsks();
      await undoLast();
      return { out: activeEscorts.length, said: said.join(' ') };
    });
    t.ok(refused.out === 0 && /cannot be undone in one step/.test(refused.said),
      'if anything else changed meanwhile, Undo refuses instead of taking that with it', JSON.stringify(refused));

    // A tag off.
    const tag = await page.evaluate(async () => {
      await removeTagFromInmateAt(0, 0);
      return { tags: currentRoster[0].tags.slice(), text: document.getElementById('undoText').textContent };
    });
    t.ok(tag.tags.length === 0 && /Took SP off ALPHA, ANDREW/.test(tag.text), 'taking a tag off offers an Undo', JSON.stringify(tag));

    // Cancelled prompts change nothing, so nothing is offered.
    const none = await page.evaluate(async () => {
      hideUndo();
      appDateTime = async () => null;
      activeEscorts.push({ id: 6, name: 'ALPHA, ANDREW', cell: '1A', so: '0441001', destination: 'Court', timeOutMs: Date.now() - 60000 });
      saveActiveEscorts();
      await new Promise((r) => setTimeout(r, 20));
      hideUndo();
      await returnEscort(6);
      return document.getElementById('undoBar').classList.contains('open');
    });
    t.eq(none, false, 'closing the box without doing anything offers no Undo');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });

  // ---- 2. The ring -------------------------------------------------------------------------------
  await withApp(base, { init: INIT }, async (page) => {
    const ring = await page.evaluate(() => {
      const read = () => ({ on: clockPanel.classList.contains('ring'),
        p: Number(clockPanel.style.getPropertyValue('--ring-p')), c: clockPanel.style.getPropertyValue('--ring-c'),
        h: Math.round(clockPanel.getBoundingClientRect().height) });
      const plainH = Math.round(clockPanel.getBoundingClientRect().height);
      warningSelect.value = '5';
      lastRoundCompleteTime = new Date(Date.now() - 26 * 60000); deadline = Date.now() + 26 * 60000; tick();
      const half = read();
      deadline = Date.now() + 3 * 60000; lastRoundCompleteTime = new Date(Date.now() - 49 * 60000); tick();
      const warn = read();
      deadline = Date.now() - 5000; tick();
      const over = read();
      isOnRound = true; roundStartTime = new Date(); tick();
      const walking = read();
      return { plainH, half, warn, over, walking };
    });
    t.ok(ring.half.on && Math.abs(ring.half.p - 50) < 2 && /--ok/.test(ring.half.c), 'half way through, half the ring is left, in green', JSON.stringify(ring.half));
    t.ok(ring.warn.p < 7 && /--warn/.test(ring.warn.c), 'in the warning, a sliver of amber', JSON.stringify(ring.warn));
    t.ok(ring.over.p === 100 && /--over/.test(ring.over.c), 'overdue, the whole ring is red', JSON.stringify(ring.over));
    t.eq(ring.walking.on, false, 'out on a round, no ring');
    t.eq(ring.half.h, ring.plainH, 'and the panel is exactly as tall with the ring as without');
  });

  // ---- 3. Keyboard -------------------------------------------------------------------------------
  await withApp(base, { init: INIT }, async (page) => {
    // The shortcuts stay off while the loading screen is up, as they should.
    await page.waitForFunction(() => getComputedStyle(document.getElementById('loadingOverlay')).display === 'none');
    await page.evaluate(midShift);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Space');
    t.eq(await page.evaluate(() => isOnRound), true, 'Space gets up for a round');
    await page.keyboard.press('Space');
    t.eq(await page.evaluate(() => isOnRound), false, 'and Space again sits down');

    await page.keyboard.press('a');
    t.ok(await page.evaluate(() => !!awayAtMs), 'A marks away from the desk');
    await page.keyboard.press('a');
    t.ok(await page.evaluate(() => !awayAtMs), 'and A again is back at the desk');

    // Typing in a box: Space is a space.
    await page.evaluate(() => { const i = document.getElementById('officerInput'); i.value = ''; i.focus(); });
    await page.keyboard.type('Dep a Smith');
    const typed = await page.evaluate(() => ({ v: document.getElementById('officerInput').value, round: isOnRound, away: !!awayAtMs }));
    t.ok(typed.v === 'Dep a Smith' && !typed.round && !typed.away, 'typing in a box types, and presses nothing', JSON.stringify(typed));

    // A question on screen: nothing.
    await page.evaluate(() => { document.activeElement.blur(); appConfirm('Test?', 'Test', false, 'Yes', 'No'); });
    await page.keyboard.press('a');
    t.ok(await page.evaluate(() => !awayAtMs), 'with a question on screen, the shortcut does nothing');
    await page.evaluate(() => { document.querySelector('#modalActions button').click(); });

    // Switched off.
    await page.evaluate(() => { const s = document.getElementById('shortcutToggle'); s.value = 'off'; s.dispatchEvent(new Event('change')); document.activeElement.blur(); });
    await page.keyboard.press('Space');
    t.eq(await page.evaluate(() => isOnRound), false, 'switched off in Post Settings, Space does nothing');
    t.eq(await page.evaluate(() => localStorage.getItem('jail_shortcuts')), 'off', 'and the switch is remembered');
  });
};
