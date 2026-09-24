'use strict';
// Codex: "keep-separate fallback keys use name alone when SO numbers are absent. Identical names
// can collide."
//
// They did, and it reached further than keep separates. A man with no SO number ("IMPORTED",
// "N/A") was known by his name alone, so two JOHN SMITHs on one unit were one man:
//
//   - removing a keep separate cleared whichever SMITH the roster listed first, leaving the
//     real partner still tagged K/S against a man who no longer had the order;
//   - once one SMITH was on an order, the other could not be picked for one of his own;
//   - the remembered tags -- DIET, MEDS, K/S -- were filed under the name, so at the next
//     import both SMITHs came in with whichever one's tags had been saved last.
//
// Now a man with no number and a namesake on the unit is told apart by his cell as well, and
// the cell follows him when he moves. A unique name works exactly as it did.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster', JSON.stringify([
    { id: 'IMPORTED', cell: '1A', name: 'SMITH, JOHN', tags: [] },
    { id: '0441001', cell: '1B', name: 'ALPHA, ANDREW', tags: [] },
    { id: 'IMPORTED', cell: '2B', name: 'JONES, BOB', tags: [] },
    { id: 'IMPORTED', cell: '3C', name: 'SMITH, JOHN', tags: [] }]));`;

exports.name = 'two men of the same name with no SO number';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const r = await page.evaluate(() => {
      const by = (name, cell) => currentRoster.find((x) => x.name === name && x.cell === cell);
      const smithA = () => by('SMITH, JOHN', '1A'), smithC = () => by('SMITH, JOHN', '3C');
      const jones = () => by('JONES, BOB', '2B'), alpha = () => by('ALPHA, ANDREW', '1B');
      const out = {};

      // SMITH in 1A is kept from ALPHA; JONES is kept from SMITH in 3C.
      linkKeepSeparate(smithA(), alpha());
      linkKeepSeparate(jones(), smithC());
      const entry = jones().ksWith[0];
      out.entryCell = entry.cell;
      out.isC = ksIs(entry, smithC());
      out.isA = ksIs(entry, smithA());
      // The other SMITH can still be picked for JONES.
      out.pickable = currentRoster.filter((x) => x !== jones() && !ksList(jones()).some((k) => ksIs(k, x)))
        .map((x) => x.cell).join(',');

      // Taking JONES's order off clears SMITH in 3C, and leaves SMITH in 1A's own order alone.
      unlinkKeepSeparate(jones());
      out.cAfter = { ks: ksList(smithC()).length, tag: (smithC().tags || []).includes('KS') };
      out.aAfter = { ks: ksList(smithA()).map((k) => k.name).join(','), tag: (smithA().tags || []).includes('KS') };

      // A unique name still works by name, as before.
      out.uniqueByName = ksIs({ name: 'JONES, BOB', id: 'IMPORTED' }, jones());
      // An entry written before cells were, with a namesake present, matches neither.
      out.legacy = [ksIs({ name: 'SMITH, JOHN', id: 'IMPORTED' }, smithA()), ksIs({ name: 'SMITH, JOHN', id: 'IMPORTED' }, smithC())];

      // Tag memory: SMITH in 1A on a diet; SMITH in 3C nothing.
      const a = smithA();
      a.tags = a.tags.concat(['DIET']); a.dietType = 'DIABETIC';
      rememberInmateTags(a);
      rememberInmateTags(smithC());
      const both = [{ id: 'IMPORTED', name: 'SMITH, JOHN', cell: '1A' }, { id: 'IMPORTED', name: 'SMITH, JOHN', cell: '3C' }];
      const ra = recallInmateTags(both[0], both), rc = recallInmateTags(both[1], both);
      out.memA = ra ? ra.dietType : null;
      out.memC = rc ? (rc.tags || []).join(',') : null;

      // A move: JONES kept from SMITH in 3C again, then that SMITH moves to 4D.
      linkKeepSeparate(jones(), smithC());
      return out;
    });
    t.eq(r.entryCell, '3C', 'a keep separate entry carries the cell of the man it is about');
    t.ok(r.isC && !r.isA, 'it means SMITH in 3C and not SMITH in 1A', JSON.stringify(r));
    t.ok(/1A/.test(r.pickable), 'the other SMITH can still be picked for a keep separate of his own', r.pickable);
    t.ok(r.cAfter.ks === 0 && !r.cAfter.tag, 'taking the order off clears the right SMITH', JSON.stringify(r.cAfter));
    t.ok(r.aAfter.ks === 'ALPHA, ANDREW' && r.aAfter.tag, "and leaves the other SMITH's own order alone", JSON.stringify(r.aAfter));
    t.ok(r.uniqueByName, 'a man whose name is unique on the unit is still matched by name');
    t.eq(JSON.stringify(r.legacy), '[false,false]', 'an old entry with no cell, with a namesake present, is matched to neither man rather than both');
    t.eq(r.memA, 'DIABETIC', "at the next import SMITH in 1A gets his own diet back");
    t.ok(r.memC === null || r.memC === '', 'and SMITH in 3C does not get it', String(r.memC));

    // The move follows him.
    const moved = await page.evaluate(async () => {
      appPrompt = async () => '4D';
      appConfirm = async () => false;
      appAlert = async () => {};
      await moveInmateCell('3C');
      const jones = currentRoster.find((x) => x.name === 'JONES, BOB');
      const smithD = currentRoster.find((x) => x.name === 'SMITH, JOHN' && x.cell === '4D');
      const smithA = currentRoster.find((x) => x.name === 'SMITH, JOHN' && x.cell === '1A');
      return { cell: jones.ksWith[0].cell, stillHim: ksIs(jones.ksWith[0], smithD), notOther: !ksIs(jones.ksWith[0], smithA) };
    });
    t.ok(moved.cell === '4D' && moved.stillHim && moved.notOther, 'moving cells, the keep separate follows him and not his namesake', JSON.stringify(moved));
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
