'use strict';
// "When the rec log is completed it pulls the name from the officer name spot and the
//  deputies on duty -- so my name would be on the rec log twice. If it could only pull from
//  deputies on duty, that would be great."
//
// The rec sheet takes its names from the Deputies on Duty box and only from there, which is
// what was asked for -- so this spec's first job is to hold that still, because it is exactly
// the sort of thing a later change would quietly undo.
//
// The duplication itself is real, and it is a matching problem rather than a source problem:
// "Dep. Simms #1535" in the officer box and "Simms" in the duty box are one deputy written
// two ways, and every check in the app compared whole strings. So the cell search printed her
// twice, and typing a name twice into the duty box put it on the rec sheet twice.

const { withApp } = require('../lib');

const recHeader = (page) => page.evaluate(async () => {
  appAlert = async () => {};
  currentRoster = [{ id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
  window.__wb = null;
  saveSheetFile = async (b) => { window.__wb = b; return { where: 'test', note: '' }; };
  await exportRecSheetXLSX();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(window.__wb.buffer || window.__wb);
  return String(wb.worksheets[0].getCell('A3').value || '');
});

const setNames = (page, officer, duty) => page.evaluate(({ o, d }) => {
  document.getElementById('officerInput').value = o;
  document.getElementById('dutyNamesInput').value = d;
  document.getElementById('postInput').value = 'E5';
}, { o: officer, d: duty });

exports.name = 'one deputy, one name on the paperwork';

exports.run = async (base, t) => {
  // ---- Who is one person and who is two ----------------------------------------------------
  await withApp(base, {}, async (page) => {
    const v = await page.evaluate(() => ({
      badge: samePerson('Dep. Simms #1535', 'Simms'),
      caps: samePerson('Deputy Simms #1535', 'SIMMS'),
      initial: samePerson('Simms, M #1535', 'M Simms'),
      order: samePerson('Simms M', 'M Simms'),
      near: samePerson('Simms', 'Simmons'),
      other: samePerson('Simms', 'Payne'),
      blank: samePerson('', 'Simms'),
      titleOnly: samePerson('Deputy', 'Simms'),
    }));
    t.soft(v.badge, 'a badge number does not make it a different deputy');
    t.soft(v.caps, 'neither does shouting it');
    t.soft(v.initial && v.order, 'nor a first initial, on either side');
    t.soft(!v.near, 'but Simms is not Simmons');
    t.soft(!v.other, 'and Simms is not Payne');
    t.soft(!v.blank, 'a blank is nobody');
    t.soft(!v.titleOnly, 'and a rank on its own is not a name');

    const kept = await page.evaluate(() =>
      dedupePeople(['Dep. Simms #1535', 'Simms', 'Payne', '', 'Dep. Payne']));
    t.soft(JSON.stringify(kept) === JSON.stringify(['Dep. Simms #1535', 'Payne']),
      'so a list of names comes back as a list of people, first spelling kept',
      JSON.stringify(kept));
  });

  // ---- The rec sheet -------------------------------------------------------------------------
  await withApp(base, {}, async (page, pageErrors) => {
    // The officer running the post is in the officer box; the floor is in the duty box.
    await setNames(page, 'Dep. Simms #1535', 'Simms/Payne');
    let head = await recHeader(page);
    // Whichever slot the shift is in -- the names go in that shift's own slot.
    t.soft(/(Aco|Bco) - Simms\/Payne/.test(head), 'the rec sheet names the deputies on duty', head);
    t.soft((head.match(/Simms/g) || []).length === 1, 'once each', head);
    t.soft(!/1535/.test(head), 'and does not reach into the officer box for a second copy', head);

    // Typed twice in the duty box -- which is the way it happens at a desk.
    await setNames(page, 'Dep. Simms #1535', 'Dep. Simms #1535/Simms/Payne');
    head = await recHeader(page);
    t.soft((head.match(/Simms/g) || []).length === 1,
      'and the same deputy entered twice is still one deputy', head);
    t.soft(/Payne/.test(head), 'without losing the one who really is a second person', head);

    // One deputy on the floor is a normal night.
    await setNames(page, 'Dep. Simms #1535', 'Simms');
    head = await recHeader(page);
    t.soft(/(Aco|Bco) - Simms\b/.test(head) && !/Payne/.test(head), 'one name stays one name', head);

    // Nothing typed in yet is a blank line, not the officer's name.
    await setNames(page, 'Dep. Simms #1535', '');
    head = await recHeader(page);
    t.soft(!/Simms/.test(head), 'an empty duty box leaves the slot empty rather than filling it in', head);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The cell search, which really did carry both -------------------------------------------
  await withApp(base, {}, async (page) => {
    await setNames(page, 'Dep. Simms #1535', 'Simms/Payne');
    const box = await page.evaluate(async () => {
      appAlert = async () => {};
      await openCellSearch('1A');
      return document.getElementById('csDeputies').value;
    });
    const lines = box.split('\n').filter(Boolean);
    t.eq(lines.length, 2, `two deputies on the search, not three -- got ${JSON.stringify(lines)}`);
    t.soft(lines.some((l) => /Simms/.test(l)) && lines.some((l) => /Payne/.test(l)),
      'and both of them are on it', JSON.stringify(lines));
    t.soft((box.match(/Simms/g) || []).length === 1, 'her name once', box);
  });

  // Somebody covering who is not in the duty box is still a deputy on the search.
  await withApp(base, {}, async (page) => {
    await setNames(page, 'Dep. Osborn #2204', 'Simms/Payne');
    const lines = await page.evaluate(async () => {
      appAlert = async () => {};
      await openCellSearch('1A');
      return document.getElementById('csDeputies').value.split('\n').filter(Boolean);
    });
    t.eq(lines.length, 3, 'three names when there really are three people');
  });
};
