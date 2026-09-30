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
// "Dep. Smith #402" in the officer box and "Smith" in the duty box are one deputy written
// two ways, and every check in the app compared whole strings. So the cell search printed them
// twice, and typing a name twice into the duty box put it on the rec sheet twice.

const { withApp } = require('../lib');

const recHeader = (page) => page.evaluate(async () => {
  appAlert = async () => {};
  appConfirm = async () => false;   // the save now offers to print: answer Done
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
      badge: samePerson('Dep. Smith #402', 'Smith'),
      caps: samePerson('Dep. Smith #402', 'SMITH'),
      initial: samePerson('Smith, M #402', 'M Smith'),
      order: samePerson('Smith M', 'M Smith'),
      near: samePerson('Smith', 'Smithson'),
      other: samePerson('Smith', 'Jones'),
      blank: samePerson('', 'Smith'),
      titleOnly: samePerson('Deputy', 'Smith'),
    }));
    t.soft(v.badge, 'a badge number does not make it a different deputy');
    t.soft(v.caps, 'neither does shouting it');
    t.soft(v.initial && v.order, 'nor a first initial, on either side');
    t.soft(!v.near, 'but Smith is not Smithson');
    t.soft(!v.other, 'and Smith is not Jones');
    t.soft(!v.blank, 'a blank is nobody');
    t.soft(!v.titleOnly, 'and a rank on its own is not a name');

    const kept = await page.evaluate(() =>
      dedupePeople(['Dep. Smith #402', 'Smith', 'Jones', '', 'Dep. Jones']));
    t.soft(JSON.stringify(kept) === JSON.stringify(['Dep. Smith #402', 'Jones']),
      'so a list of names comes back as a list of people, first spelling kept',
      JSON.stringify(kept));
  });

  // ---- The rec sheet -------------------------------------------------------------------------
  await withApp(base, {}, async (page, pageErrors) => {
    // The officer running the post is in the officer box; the floor is in the duty box.
    await setNames(page, 'Dep. Smith #402', 'Smith/Jones');
    let head = await recHeader(page);
    // Whichever slot the shift is in -- the names go in that shift's own slot.
    t.soft(/(Aco|Bco) - Smith\/Jones/.test(head), 'the rec sheet names the deputies on duty', head);
    t.soft((head.match(/Smith/g) || []).length === 1, 'once each', head);
    t.soft(!/1535/.test(head), 'and does not reach into the officer box for a second copy', head);

    // Typed twice in the duty box -- which is the way it happens at a desk.
    await setNames(page, 'Dep. Smith #402', 'Dep. Smith #402/Smith/Jones');
    head = await recHeader(page);
    t.soft((head.match(/Smith/g) || []).length === 1,
      'and the same deputy entered twice is still one deputy', head);
    t.soft(/Jones/.test(head), 'without losing the one who really is a second person', head);

    // One deputy on the floor is a normal night.
    await setNames(page, 'Dep. Smith #402', 'Smith');
    head = await recHeader(page);
    t.soft(/(Aco|Bco) - Smith\b/.test(head) && !/Jones/.test(head), 'one name stays one name', head);

    // Nothing typed in yet is a blank line, not the officer's name.
    await setNames(page, 'Dep. Smith #402', '');
    head = await recHeader(page);
    t.soft(!/Smith/.test(head), 'an empty duty box leaves the slot empty rather than filling it in', head);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The cell search, which is the form that was doing it -----------------------------------
  // It carried the officer box AND the duty box, so one deputy written two ways -- "Dep. Smith
  // #402" at the top of the app, "Smith" in the duty box -- came out as two deputies.
  const csDeputies = (page) => page.evaluate(async () => {
    appAlert = async () => {};
    await openCellSearch('1A');
    return document.getElementById('csDeputies').value;
  });

  await withApp(base, {}, async (page) => {
    await setNames(page, 'Dep. Smith #402', 'Smith/Jones');
    const box = await csDeputies(page);
    const lines = box.split('\n').filter(Boolean);
    t.eq(lines.length, 2, `two deputies on the search, not three -- got ${JSON.stringify(lines)}`);
    t.soft(lines.some((l) => /Smith/.test(l)) && lines.some((l) => /Jones/.test(l)),
      'and both of them are on it', JSON.stringify(lines));
    t.soft((box.match(/Smith/g) || []).length === 1, 'the same deputy once', box);
    t.soft(!/1535/.test(box), 'from Deputies on Duty, which is what was asked for', box);
  });

  // Even a name the dedup could never match is not added: the duty box is the source.
  await withApp(base, {}, async (page) => {
    await setNames(page, 'Dep. Osborn #2204', 'Smith/Jones');
    const lines = (await csDeputies(page)).split('\n').filter(Boolean);
    t.eq(lines.length, 2, 'the officer box is not a third deputy');
    t.soft(!lines.join(' ').includes('Osborn'), 'whoever is on the floor is who is in the duty box',
      JSON.stringify(lines));
  });

  // But a blank duty box must not put a blank Deputies line on a county form.
  await withApp(base, {}, async (page) => {
    await setNames(page, 'Dep. Smith #402', '');
    const lines = (await csDeputies(page)).split('\n').filter(Boolean);
    t.eq(lines.length, 1, 'with nothing in the duty box, the officer name fills in');
    t.soft(/Smith/.test(lines[0] || ''), 'so the form is not signed by nobody', JSON.stringify(lines));
  });
};
