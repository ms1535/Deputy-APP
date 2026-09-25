'use strict';
// "An at a glance mode -- have the regular detailed view, but also an optional stripped-down
//  view showing essentially the whole housing unit as a status board: occupancy, timer
//  condition, special status, and nothing else."
//
// The Unit Board: the floorboard's own pods and beds, one tile a cell, coloured for empty /
// dirty / down / out / rec / locked, with the safety tags as badges, under a head that shows the
// round clock in its current state. It follows the app; it is not a second copy of anything. It
// stays up across a reload, and the alarm and the keyboard keep working under it.

const { withApp } = require('../lib');

const ROSTER = JSON.stringify(JSON.stringify([
  { id: '0441001', cell: '1A', name: 'ALPHA, ANDREW', tags: ['KS'] },
  { id: '0441002', cell: '1B', name: 'BRAVO, BEN', tags: [] },
  { id: '0441003', cell: '2A', name: 'CHARLIE, CARL', tags: ['SP'] },
  { id: '0441004', cell: '3A', name: 'DELTA, DAVID', tags: [] },
  { id: '0441006', cell: '4A', name: 'FOX, FRED', tags: ['WM', '2DM', 'PC'] },
  { id: '0441007', cell: '4B', name: 'GOLF, GUS', tags: ['2DM'] },
  { id: '0441005', cell: '9Z', name: 'ECHO, ED', tags: [] },
]));
const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster', ${ROSTER});
  localStorage.setItem('jail_timer_profile', JSON.stringify({ officerName: 'Test', postUnit: 'E5' }));`;
const tile = (page, id) => page.evaluate((id) => {
  const el = [...document.querySelectorAll('#ubGrid .ub-cell')].find((c) => c.querySelector('.ub-id').textContent === id);
  return el ? { cls: el.className, text: el.textContent.replace(/\s+/g, ' ').trim() } : null;
}, id);

exports.name = 'the unit board, the whole unit at a glance';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    await page.waitForFunction(() => getComputedStyle(document.getElementById('loadingOverlay')).display === 'none');
    await page.evaluate(() => {
      offlineCells = [{ cell: '1C', status: 'CLEANING' }, { cell: '1D', status: 'MAINTENANCE' }];
      activeEscorts.push({ id: 1, name: 'BRAVO, BEN', cell: '1B', destination: 'Court', timeOutMs: Date.now() - 600000 });
      activeRec.push({ cell: '2A', name: 'CHARLIE, CARL', startMs: Date.now() });
      lockdowns['3A'] = { name: 'DELTA, DAVID', reason: 'Test', sinceMs: Date.now() };
      lastRoundCompleteTime = new Date(Date.now() - 600000); deadline = Date.now() + 30 * 60000; tick();
      document.activeElement && document.activeElement.blur();
    });
    await page.keyboard.press('b');
    t.ok(await page.evaluate(() => document.getElementById('unitBoard').classList.contains('open')), 'B opens the unit board');

    const a = await tile(page, '1A'), b = await tile(page, '1B'), c = await tile(page, '1C'), d = await tile(page, '1D');
    const r = await tile(page, '2A'), l = await tile(page, '3A'), e = await tile(page, '1E');
    t.ok(a && /ALPHA/.test(a.text) && /K\/S/.test(a.text), 'a cell shows the last name and its K/S badge', JSON.stringify(a));
    t.ok(b && /\bout\b/.test(b.cls) && /COURT/.test(b.text), 'out at court is blue and says where', JSON.stringify(b));
    t.ok(c && /dirty/.test(c.cls) && /DIRTY/.test(c.text), 'a cell needing cleaning says so', JSON.stringify(c));
    t.ok(d && /down/.test(d.cls) && /DOWN/.test(d.text), 'a cell down for maintenance says so', JSON.stringify(d));
    t.ok(r && /\brec\b/.test(r.cls) && /SP/.test(r.text), 'at rec is green, and keeps its SP badge', JSON.stringify(r));
    t.ok(l && /lock/.test(l.cls) && /LOCKED/.test(l.text), 'locked down is red', JSON.stringify(l));
    t.ok(e && /empty/.test(e.cls), 'an empty cell is shown empty', JSON.stringify(e));
    t.ok(/9Z ECHO/.test(await page.evaluate(() => document.getElementById('ubExtra').textContent)),
      'somebody in a cell the layout does not have is listed, not dropped');

    // In the printed floorboard's colours: WORKS and 2 DEP fill the whole tile, red and yellow;
    // with both, red and a 2 DEP badge; PC pink -- and PC on the roster pink too (it was cyan).
    const colours = await page.evaluate(() => {
      const tileBg = (id) => { const el = [...document.querySelectorAll('#ubGrid .ub-cell')].find((c) => c.querySelector('.ub-id').textContent === id);
        return el ? getComputedStyle(el).backgroundColor : null; };
      const bg = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).backgroundColor : null; };
      const probe = document.createElement('span'); probe.className = 'status-tag tag-PC'; document.body.appendChild(probe);
      const rosterPc = getComputedStyle(probe).color; probe.remove();
      return { both: tileBg('4A'), dm: tileBg('4B'), dmBadgeOnBoth: bg('#ubGrid .ub-badge.tag-2DM'), pc: bg('#ubGrid .ub-badge.tag-PC'), rosterPc };
    });
    t.eq(colours.both, 'rgb(255, 80, 80)', 'WORKS fills the whole tile red, as on the printed floorboard (and wins over 2 DEP)');
    t.eq(colours.dm, 'rgb(204, 204, 0)', '2 DEP fills the whole tile yellow, as on the printed floorboard');
    t.eq(colours.dmBadgeOnBoth, 'rgb(204, 204, 0)', 'with both, 2 DEP is still shown as a badge on the red tile');
    t.eq(colours.pc, 'rgb(255, 102, 204)', 'PC is pink, as on the printed floorboard');
    t.eq(colours.rosterPc, 'rgb(255, 102, 204)', 'and PC is pink on the roster too');

    // The head follows the clock.
    let head = await page.evaluate(() => ({ cls: document.getElementById('ubHead').className, clock: document.getElementById('ubClock').textContent,
      facts: document.getElementById('ubFacts').textContent }));
    t.ok(/\bok\b/.test(head.cls) && /^\d\d:\d\d$/.test(head.clock) && /N\/C/.test(head.facts) && /Out of unit/.test(head.facts),
      'the head shows the countdown, the count and who is out', JSON.stringify(head));
    const sub = await page.evaluate(() => document.getElementById('ubSub').textContent);
    t.ok(/^Last back at desk: \d\d:\d\d$/.test(sub), 'and the time last back at the desk, for the log book', sub);
    await page.evaluate(() => { deadline = Date.now() - 5000; tick(); });
    head = await page.evaluate(() => ({ cls: document.getElementById('ubHead').className, status: document.getElementById('ubStatus').textContent }));
    t.ok(/over/.test(head.cls) && /OVERDUE/.test(head.status), 'overdue turns the head red, with the alarm still running', JSON.stringify(head));

    // Space still gets up with the board showing.
    await page.keyboard.press('Space');
    t.eq(await page.evaluate(() => isOnRound), true, 'Space gets up for a round from the board');
    head = await page.evaluate(() => document.getElementById('ubHead').className);
    t.ok(/walk/.test(head), 'and the head turns blue while walking', head);

    // The round and away buttons are on the board too -- no going back to the full view to get up.
    await page.evaluate(() => { toggleRound({ skipInventoryPrompt: true }); deadline = Date.now() + 30 * 60000; tick(); });
    t.eq(await page.evaluate(() => isOnRound), false, 'sat back down');
    let btn = await page.evaluate(() => document.getElementById('ubRoundBtn').textContent);
    t.ok(/Start Next Round/i.test(btn), 'the board shows the round button, worded as the real one', btn);
    await page.click('#ubRoundBtn');
    btn = await page.evaluate(() => ({ on: isOnRound, text: document.getElementById('ubRoundBtn').textContent,
      open: document.getElementById('unitBoard').classList.contains('open') }));
    t.ok(btn.on && /Complete Round/i.test(btn.text) && btn.open, 'clicking it on the board starts the round, and the board stays up', JSON.stringify(btn));
    await page.click('#ubRoundBtn');
    t.eq(await page.evaluate(() => isOnRound), false, 'and clicking it again completes the round');
    await page.click('#ubAwayBtn');
    const away = await page.evaluate(() => ({ away: !!awayAtMs, text: document.getElementById('ubAwayBtn').textContent }));
    t.ok(away.away && /Back At Desk/i.test(away.text), 'the away button works from the board too', JSON.stringify(away));
    await page.click('#ubAwayBtn');

    // It stays up across a reload; Esc goes back.
    await page.reload();
    await page.waitForFunction(() => typeof window.toggleUnitBoard === 'function');
    t.ok(await page.evaluate(() => document.getElementById('unitBoard').classList.contains('open')), 'the board is still up after a reload');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('loadingOverlay')).display === 'none');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    t.ok(await page.evaluate(() => !document.getElementById('unitBoard').classList.contains('open')), 'Esc goes back to the full app');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
