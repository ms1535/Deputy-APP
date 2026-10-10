'use strict';
// "Add the deputy roster to Post Monitor so they can be selected from a list and already have
//  their badge number." Then: "the deputy roster can live in the folder with diets, visits and
//  inmate roster."
//
// The seniority spreadsheet sits in Deputy APP\Housing - Diet - Visits - Deputies. The app reads it when
// the folder links (quietly, only when it has changed) and keeps a copy. "Pick" beside Officer,
// Deputies on Duty and the shift-start "Who is on the post" opens the list. Names go in the way
// they are typed on this post: "Simms #1535", "Simms #1535 / Payne #1531" -- with the badge,
// because the list has surnames shared by two deputies. Nothing is built into the app.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

// Laid out like the JAK A CO seniority list: a merged title row with the date, then
// seniority, last, first, badge, title, note -- no header row.
const MAKE_XLSX = async (rows) => {
  ensureExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Seniority');
  ws.addRow(['JAK A CO SENIORITY LIST - 08/24/2026']);
  ws.mergeCells('A1:F1');
  rows.forEach((r) => ws.addRow(r));
  return new Uint8Array(await wb.xlsx.writeBuffer());
};
const PEOPLE = [
  [1, 'CHRISTIE', 'MICHAEL', 725, 'DEPUTY 2 POTC RET.', ''],
  [2, 'JONES', 'ALAN', 1111, 'DEPUTY 2', ''],
  [3, 'SIMMS', 'MICHAEL', 1535, 'DEPUTY 1', ''],
  [4, 'JONES', 'BETH', 2222, 'DEPUTY 1', 'Transfer to Patrol'],
  [5, 'PAYNE', 'CHRIS', 1531, 'DEPUTY 1', ''],
];

const SETUP = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  (${FAKE_SHARE.toString()})();`;

exports.name = 'the deputy roster: names and badges picked from the list on the drive';

exports.run = async (base, t) => {
  await withApp(base, { init: SETUP }, async (page, pageErrors) => {
    // Before there is any roster: the window says where to put it.
    let r = await page.evaluate(() => { openDepRoster('officer'); const s = document.getElementById('depRosterInfo').textContent; closeDepRoster(); return s; });
    t.ok(/No deputy roster yet/.test(r) && /Housing - Diet - Visits - Deputies/.test(r), 'with no roster, the window says where to save it', r);
    t.eq(await page.evaluate(() => /BUILT_IN_DEPUTY|DEPUTY_SEED|"CHRISTIE"/.test(document.documentElement.innerHTML) ? 'yes' : 'no'), 'no',
      'no list is built into the app');

    // The folder, with the spreadsheet in it.
    await page.evaluate(async ({ mk, people }) => {
      const files = {};
      window.__share.__dirs['Housing - Diet - Visits - Deputies'] = { name: 'Housing - Diet - Visits - Deputies', kind: 'directory',
        entries: async function* () { for (const n of Object.keys(files)) yield [n, { kind: 'file', name: n, getFile: async () => files[n] }]; } };
      window.__put = (n, bytes, ageMs) => { files[n] = new File([bytes], n, { lastModified: Date.now() - (ageMs || 0) }); };
      window.__make = eval('(' + mk + ')');
      __put('Deputy Roster.xlsx', await __make(people), 60000);
      __put('Housing Roster.pdf', new Uint8Array([37, 80, 68, 70]), 0);   // not a deputy list
    }, { mk: MAKE_XLSX.toString(), people: PEOPLE });
    await linkFakeShare(page);
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('jail_deputy_directory') || '[]')).length === 5, null, { timeout: 8000 }).catch(() => {});
    r = await page.evaluate(() => ({ dir: JSON.parse(localStorage.getItem('jail_deputy_directory') || '[]'),
      meta: JSON.parse(localStorage.getItem('jail_deputy_directory_meta') || '{}') }));
    t.eq(r.dir.length, 5, 'linking the folder reads the roster from Housing - Diet - Visits - Deputies');
    t.ok(r.meta.asOf === '08/24/2026' && r.meta.source === 'Deputy Roster.xlsx', 'with the list date and the file it came from', JSON.stringify(r.meta));

    // ---- Officer -------------------------------------------------------------------------
    r = await page.evaluate(() => {
      openDepRoster('officer');
      const names = [...document.querySelectorAll('#depRosterList .dep-pick-name')].map((b) => b.textContent);
      [...document.querySelectorAll('#depRosterList .dep-pick-name')].find((b) => /Simms/.test(b.textContent)).click();
      return { names, officer: officerInput.value, open: document.getElementById('depRosterOverlay').classList.contains('open') };
    });
    t.ok(r.names.includes('Simms, Michael #1535') && r.names.includes('Jones, Beth #2222'), 'the list shows name and badge', JSON.stringify(r.names));
    t.eq(r.officer, 'Simms #1535', 'clicking a name puts "Simms #1535" in Officer -- no "Dep."');
    t.eq(r.open, false, 'and closes the window');

    // ---- Deputies on Duty, with two Joneses ------------------------------------------------
    r = await page.evaluate(() => {
      openDepRoster('duty');
      for (const b of ['1535', '1111', '2222']) setDepDutyPick(b, true);
      applyDepDuty();
      return { duty: dutyNamesInput.value, pair: onDutyNames() };
    });
    await page.waitForTimeout(50);
    t.eq(r.duty, 'Simms #1535 / Jones #1111 / Jones #2222', 'ticked deputies go in with badges, in the order ticked');
    t.ok(r.pair[0] === 'Simms #1535' && r.pair[1] === 'Jones #1111', 'the paperwork pair is read from it as before', JSON.stringify(r.pair));
    r = await page.evaluate(() => ({
      people: dedupePeople(['Jones #1111', 'Jones #2222']),
      same: [samePerson('Dep. Smith #402', 'Smith'), samePerson('Smith #402', 'Smith #402'), samePerson('Jones #1111', 'Jones #2222')],
    }));
    t.eq(r.people.length, 2, 'two deputies with the same surname are two people, not one typed twice');
    t.eq(JSON.stringify(r.same), JSON.stringify([true, true, false]), 'and a name with or without the badge is still one person');

    // Reopened: what is in the box is what is ticked, typed or picked.
    r = await page.evaluate(() => {
      dutyNamesInput.value = 'Payne / Simms #1535';
      openDepRoster('duty');
      const ticked = [...document.querySelectorAll('#depRosterList input:checked')].map((c) => c.closest('.dep-row').textContent);
      closeDepRoster();
      return ticked;
    });
    t.ok(r.length === 2 && r.some((x) => /Payne/.test(x)) && r.some((x) => /Simms/.test(x)),
      'reopened, the ticks match the box -- a unique surname typed on its own counts', JSON.stringify(r));

    // ---- Stars -----------------------------------------------------------------------------
    r = await page.evaluate(() => {
      openDepRoster('duty');
      toggleDepStar('1531'); toggleDepStar('1535');
      depDutyPicks = [];
      tickStarredForDuty();
      const first = document.querySelector('#depRosterList .dep-band').textContent;
      const order = [...document.querySelectorAll('#depRosterList .dep-row')].slice(0, 2).map((x) => x.textContent);
      applyDepDuty();
      return { first, order, duty: dutyNamesInput.value };
    });
    t.ok(/Starred/i.test(r.first) && r.order.some((x) => /Payne/.test(x)) && r.order.some((x) => /Simms/.test(x)),
      'starred deputies sit at the top, in seniority order', JSON.stringify(r));
    t.eq(r.duty, 'Payne #1531 / Simms #1535', 'Tick starred, then Set, fills the shift in one go');

    // ---- Start of shift ---------------------------------------------------------------------
    r = await page.evaluate(() => {
      document.getElementById('soDeputy').value = '';
      openDepRoster('shiftStart');
      [...document.querySelectorAll('#depRosterList .dep-pick-name')].find((b) => /Payne/.test(b.textContent)).click();
      return document.getElementById('soDeputy').value;
    });
    t.eq(r, 'Payne #1531', 'Pick on the shift-start box fills "Who is on the post"');

    // ---- The spreadsheet is updated: a transfer drops off, and off the stars ----------------
    r = await page.evaluate(async ({ people }) => {
      __put('Deputy Roster.xlsx', await __make(people.filter((p) => p[3] !== 1531)), 0);
      await checkDeputyRosterFile({ quiet: true });
      return { n: JSON.parse(localStorage.getItem('jail_deputy_directory')).length,
        favs: JSON.parse(localStorage.getItem('jail_deputy_favorites')) };
    }, { people: PEOPLE });
    t.eq(r.n, 4, 'an updated spreadsheet is read on the next look');
    t.eq(JSON.stringify(r.favs), JSON.stringify(['1535']), 'and somebody gone from the list comes off the stars');

    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
