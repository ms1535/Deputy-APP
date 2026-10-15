'use strict';
// "Would it be possible to have the post program ... process where they would be better housed
//  in the unit" -- and "we decide who goes where, since we know the inmates and how they act."
//
// The deputies set the statuses; the app ranks the open cells and says why, and never moves
// anybody. E5: pod 1 for 2-deputy moves / not stable, 2-4 general MH, 5 and 6 works moves and
// behavioral (6 the severe ones). A man who floods his cell or spreads feces goes in 5 or 6,
// nearest the drain, which is mid-row at C there. Keep separates never share a pod. The custody
// level comes off the IMACS Pod Worksheet; lower is higher risk.
//
// The names are invented.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'where should he go: cell suggestions for E5';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    // ---- Custody level read off the worksheet ------------------------------------------------
    let r = await page.evaluate(async () => {
      appAlert = async () => {}; appConfirm = async () => false;
      document.getElementById('postInput').value = 'E5';
      document.getElementById('rosterPasteArea').value = [
        '01-A ALPHA ANDREW W 0003428 20260519028 VFEL IN-CELL 0306 5-Medium',
        '02-B BRAVO BRENDAN W 0039195 20260727047 FEL IN-CELL 0564 3-High Medium',
        '05-C CHARLIE MARCUS D 0192847 20260726011 FEL IN-CELL 0684 1-High',
      ].join('\n');
      await processPastedRoster();
      return currentRoster.map((x) => `${x.cell}|${x.custody}|${x.custodyText}`);
    });
    t.eq(JSON.stringify(r), JSON.stringify(['1A|5|5-Medium', '2B|3|3-High Medium', '5C|1|1-High']),
      'custody level and its name come off each worksheet row');
    t.eq(await page.evaluate(() => custodyFromTokens(['0306', '8-Medium', '01-B'], 0)), null, 'the scale runs 1 to 7: an 8 is not a custody level');
    t.eq(await page.evaluate(() => [1, 3, 4, 7].map((n) => highRiskCustody({ custody: String(n) }))).then(JSON.stringify),
      JSON.stringify([true, true, false, false]), 'high risk is 1 to 3');
    t.ok(await page.evaluate(() => /CUSTODY 3-High Medium/.test(document.getElementById('rosterList').textContent)),
      'and show on the roster row');

    const suggest = (man) => page.evaluate((m) => {
      const s = suggestCells(m, currentRoster, offlineCells);
      return { top: s.results.slice(0, 5).map((x) => x.cell), why: s.results[0] && s.results[0].reasons.join(', '),
               out: s.ruledOut.map((x) => x.cell), all: s.results.map((x) => x.cell) };
    }, man);

    // ---- Floods his cell: 5 or 6, nearest the drain (5C is taken) -----------------------------
    r = await suggest({ name: 'NEW', cell: '', tags: ['FLOOD'] });
    t.eq(JSON.stringify(r.top), JSON.stringify(['5B', '5D', '5A', '5E', '6C']),
      'a man who floods his cell: pod 5 beside the drain first, then out from it, then 6 at its drain');
    t.ok(/pod 5 is for works moves \/ behavioral/.test(r.why) && /next to the drain/.test(r.why), 'and says why', r.why);

    r = await suggest({ name: 'NEW', cell: '', tags: ['SEV'] });
    t.eq(r.top[0], '6A', 'severe behavioral: pod 6 first');
    r = await suggest({ name: 'NEW', cell: '', tags: ['SEV', 'FECES'] });
    t.eq(r.top[0], '6C', 'severe and spreads feces: pod 6, at the drain');

    r = await suggest({ name: 'NEW', cell: '', tags: ['2DM'] });
    t.ok(r.top.every((c) => /^1/.test(c)), '2 deputy move: pod 1 cells first', JSON.stringify(r.top));

    r = await suggest({ name: 'NEW', cell: '', tags: [] });
    t.ok(r.top.every((c) => /^[234]/.test(c)), 'general MH: pods 2-4 first', JSON.stringify(r.top));
    t.ok(/^[56]/.test(r.all[r.all.length - 1]), 'and 5 and 6 last, kept for the men who need them');

    // ---- Closed cells are not offered; a K/S pod is ruled out, with the reason --------------
    r = await page.evaluate(() => {
      offlineCells = [{ cell: '6C', status: 'MAINTENANCE' }];
      const man = { name: 'DELTA, DAVID', cell: '', id: '0100009', tags: ['SEV', 'FLOOD'] };
      const partner = currentRoster.find((x) => x.cell === '2B');
      linkKeepSeparate(man, partner);
      const s = suggestCells(man, currentRoster, offlineCells);
      const g = suggestCells({ name: 'ECHO', cell: '', tags: [], ksWith: man.ksWith }, currentRoster, offlineCells);
      return { has6C: s.results.some((x) => x.cell === '6C'), ruled: g.ruledOut.length,
               outWhy: suggestCells(Object.assign({}, man, { tags: [] }), currentRoster, offlineCells).ruledOut.map((x) => x.cell + ' ' + x.why) };
    });
    t.eq(r.has6C, false, 'a cell down for maintenance is not offered');
    t.ok(r.outWhy.length === 4 && r.outWhy.every((x) => /^2[ACDE] keep separate from BRAVO, BRENDAN in pod 2$/.test(x)),
      'a pod with his keep separate is ruled out, and says who', JSON.stringify(r.outWhy));

    // ---- Housed against the rules: flagged under the button --------------------------------------
    r = await page.evaluate(() => {
      offlineCells = [];
      currentRoster.find((x) => x.cell === '1A').tags = ['FLOOD'];
      saveRosterData(); filterRoster();
      const note = document.getElementById('placementNote');
      return { shown: note.style.display !== 'none', text: note.textContent, w: housingWarnings(currentRoster) };
    });
    t.ok(r.shown && /1 housed against the placement rules/.test(r.text), 'the roster panel says someone is housed against the rules', r.text);
    t.ok(/ALPHA, ANDREW \(1A\) floods his cell -- normally housed in 5 or 6/.test(r.w[0]), 'and the check names him and why', r.w[0]);

    // ---- The button, end to end ---------------------------------------------------------------
    r = await page.evaluate(async () => {
      const said = [];
      appAlert = async (m) => { said.push(String(m)); };
      const picks = ['0'];                       // ALPHA, first on the roster
      appSelect = async () => picks.shift();
      await openPlacement();
      return said.join(' | ');
    });
    t.ok(/ALPHA, ANDREW \(1A\) -- floods his cell, custody 5-Medium/.test(r) && /Open cells, best first:\n1\. 5B/.test(r)
      && /A suggestion only/.test(r), 'Where Should He Go? lists the best cells for him, with reasons', r);

    r = await page.evaluate(async () => {
      const said = [];
      appAlert = async (m) => { said.push(String(m)); };
      document.getElementById('postInput').value = 'B4';
      await openPlacement();
      document.getElementById('postInput').value = 'E5';
      return said.join(' | ');
    });
    t.ok(/set up for E5's layout/.test(r), 'on another post it says it is set up for E5', r);

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
