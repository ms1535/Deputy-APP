'use strict';
// A paper handoff of the cell tracker, for a relief who does not use the app.
//
// The tracker knows which cells are open, which need a wipe-down before anybody goes in them,
// and which are shut for a deep clean or hard down for maintenance. That is the answer to the
// question the next shift and Classification both ask -- "what have you got?" -- and until now
// it only existed on a screen in this window.
//
// The distinction that has to survive the printing is OPEN versus NEEDS CLEANING. Both are
// empty cells. Only one of them can take a man tonight, and a sheet that calls them both
// "available" puts somebody in a cell that has not been wiped down.

const { withApp } = require('../lib');

const CELLS = `
  localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_offline_cells', JSON.stringify([
    { cell: '2C', status: 'CLEANING' },
    { cell: '1A', status: 'EMPTY' },
    { cell: '10B', status: 'MAINTENANCE', archibus: '778812', since: ${Date.now() - 3 * 86400000} },
    { cell: '4D', status: 'DEEPCLEAN', since: ${Date.now() - 86400000} }
  ]));
`;

const sheet = (page) => page.evaluate(async () => {
  window.print = () => { window.__printed = (window.__printed || 0) + 1; };
  await printOpenCellList();
  const s = document.getElementById('printSheet');
  return {
    text: s.textContent.replace(/\s+/g, ' '),
    rows: Array.from(s.querySelectorAll('tbody tr')).map((r) =>
      Array.from(r.querySelectorAll('td')).map((d) => d.textContent.trim())),
    heads: Array.from(s.querySelectorAll('th')).map((h) => h.textContent.trim()),
    printed: window.__printed || 0,
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
});

exports.name = 'the open / dirty cell list on paper';

exports.run = async (base, t) => {
  await withApp(base, { init: CELLS }, async (page, pageErrors) => {
    await page.evaluate(() => { postInput.value = 'E5'; officerInput.value = 'SIMMS'; });
    const out = await sheet(page);

    t.eq(out.printed, 1, 'the button prints');
    t.soft(/E5 — Open \/ Dirty Cell List/.test(out.text), 'the sheet says which unit it is for',
      out.text.slice(0, 80));
    t.soft(/by SIMMS/.test(out.text), 'and who printed it', out.text.slice(0, 160));

    t.eq(out.rows.length, 4, 'every cell the tracker carries is on it');
    // Sorted the way a deputy walks the unit, not the way the array happened to be built --
    // and numerically, so 10B is not filed between 1A and 2C.
    t.eq(out.rows.map((r) => r[0]).join(','), '1A,2C,4D,10B',
      'in cell order, counting numerically');

    const byCell = Object.fromEntries(out.rows.map((r) => [r[0], r]));
    // The whole point of the sheet.
    t.eq(byCell['1A'][1], 'OPEN / EMPTY', 'an open cell says it is open');
    t.eq(byCell['2C'][1], 'NEEDS CLEANING',
      'and a dirty one is not called available -- both are empty, only one can take a man tonight');
    t.soft(/Clean before assigning/.test(byCell['2C'][2]),
      'with what has to happen first', byCell['2C'][2]);
    t.soft(/Ready to assign/.test(byCell['1A'][2]), 'against the one that is ready', byCell['1A'][2]);

    t.soft(/MAINTENANCE/.test(byCell['10B'][1]),
      'a cell that is down is marked down, not left looking usable', byCell['10B'][1]);
    t.soft(/778812/.test(byCell['10B'][2]),
      'with the Archibus number, which is what anybody chasing it needs', byCell['10B'][2]);
    t.soft(/closed \d+h/.test(byCell['10B'][2]),
      'and how long it has been like that, because that is the argument for chasing it',
      byCell['10B'][2]);
    t.soft(/DEEP CLEAN/.test(byCell['4D'][1]), 'and a deep clean is its own thing', byCell['4D'][1]);

    t.soft(out.heads.join(',') === 'Cell,Status,Details,Checked',
      'with a column to tick off against, since this is being walked', out.heads.join(','));
    t.soft(/Handed to/.test(out.text),
      'and somewhere to write who took it, because that is what a handoff sheet is for',
      out.text.slice(-140));

    t.soft(/OPEN \/ DIRTY CELL LIST PRINTED: 1 ready, 1 need cleaning, 2 closed\/down/
      .test(out.events.join('|')),
      'the log records it went out, and the counts on it', out.events.slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // An empty tracker prints a sheet that says so rather than a bare heading with a blank space
  // under it -- "nothing recorded" and "nobody filled this in" have to be told apart by whoever
  // picks it up.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await sheet(page);
    t.eq(out.rows.length, 0, 'nothing to list');
    t.soft(/No open, dirty, or out-of-service cells/.test(out.text),
      'and the sheet says that in words', out.text.slice(0, 200));
    t.eq(out.printed, 1, 'it still prints, because a nil return is an answer');
  });
};
