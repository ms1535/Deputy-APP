'use strict';
// The leave book is typed by hand at the other end of the building, and it spells people
// differently from the realignment sheet. The import reported those names and stopped there --
// on the real book that is 189 entries for deputies who ARE on the roster, every one of them
// somebody shown at work on a day they are off. The report scrolled past once a week and there
// was nothing to press.
//
// The rule does not change: a name is never guessed. Nothing here is preselected. A person says
// who the name is, the answer is kept, and the same rows are read again with it -- so the same
// nine misspellings do not have to be settled every week.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [
    { name: 'ZALIPKSI', group: 'M/T', post: 'E5' },
    { name: 'J HARGER', group: 'M/T' },
    { name: 'S HARGER', group: 'M/T' },
  ],
});

// Rows in the shape readJakLeaveBook hands to the importer.
const ROWS = `[
  { name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
  { name: 'ZALIPSKI', type: 'VA8', hours: 8, date: '2026-08-13', section: 'leave' },
  { name: 'HARGER',   type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
  { name: 'NOBODY',   type: 'VA8', hours: 8, date: '2026-08-12', section: 'leave' },
  { name: 'ZALIPKSI', type: 'SK8', hours: 8, date: '2026-08-14', section: 'leave' }
]`;

exports.name = 'a leave-book name can be matched by hand once, and stays matched';

exports.run = async (base, t) => {
  // ---- what the import cannot place is offered for matching --------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const first = await page.evaluate((rowsSrc) => {
      const rows = eval(rowsSrc);
      const result = importJakLeaveRows(rows, 'book.xlsx');
      return { added: result.added, entries: state.leave.length,
               typos: result.typos.size, ambiguous: result.ambiguous.size };
    }, ROWS);
    t.softEq(first.added, 1, 'only the row that matched exactly is imported to start with');
    t.soft(first.typos === 1, 'a misspelling is reported', String(first.typos));
    t.soft(first.ambiguous === 1, 'and so is a surname two people share', String(first.ambiguous));

    // The dialog lists them, worst first, and preselects nothing.
    await page.evaluate(() => { askMatchNames(); });
    await page.waitForFunction(() =>
      document.getElementById('modalTitle').textContent === 'Names the leave book uses');

    const dialog = await page.evaluate(() => ({
      labels: Array.from(document.querySelectorAll('#modalBody label'))
        .map((l) => l.textContent.replace(/\s+/g, ' ').trim()),
      preselected: Array.from(document.querySelectorAll('#modalBody select'))
        .map((s) => s.value),
    }));
    t.softEq(dialog.labels.length, 3, 'every name it could not place is listed',
      dialog.labels.join(' | '));
    t.soft(/ZALIPSKI/.test(dialog.labels[0]) && /2 entries/.test(dialog.labels[0]),
      'worst first, with how many days it is costing', dialog.labels[0]);
    t.soft(/looks like ZALIPKSI/.test(dialog.labels[0]),
      'and what the matcher thinks, as a hint on the label', dialog.labels[0]);
    t.soft(dialog.labels.some((l) => /J HARGER or S HARGER/.test(l)),
      'a shared surname says who it could be', dialog.labels.join(' | '));
    t.softEq(dialog.preselected.join(''), '',
      'nothing is preselected -- the app still never guesses a name',
      JSON.stringify(dialog.preselected));

    // A person answers two of them and leaves the third.
    const applied = await page.evaluate(() => {
      const pick = (starts, depName) => {
        const lab = Array.from(document.querySelectorAll('#modalBody label'))
          .find((l) => l.textContent.trim().toUpperCase().startsWith(starts));
        const d = state.deputies.find((x) => x.name === depName);
        document.getElementById(lab.getAttribute('for')).value = d ? d.id : 'none';
      };
      pick('ZALIPSKI', 'ZALIPKSI');
      pick('HARGER', 'J HARGER');
      pick('NOBODY', null);          // not one of ours
      document.querySelector('#modalActions [data-modal-primary]').click();
      return true;
    });
    t.soft(applied, 'the answers are saved');

    await page.waitForFunction(() => /matched/.test(document.getElementById('modalTitle').textContent));
    const after = await page.evaluate(() => ({
      entries: state.leave.length,
      title: document.getElementById('modalTitle').textContent,
      zal: state.leave.filter((l) => deputyName(l.deputyId) === 'ZALIPKSI').length,
      harger: state.leave.filter((l) => deputyName(l.deputyId) === 'J HARGER').length,
    }));
    t.soft(after.entries > first.entries,
      'matching a name brings its leave in without re-reading the file',
      first.entries + ' -> ' + after.entries);
    t.soft(after.zal >= 1, 'the misspelled name lands on the right deputy');
    t.soft(after.harger >= 1, 'and so does the one the book gave no initial for');
    t.soft(!/&mdash;/.test(after.title), 'the title reads as text, not markup', after.title);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- and it stays said -------------------------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const kept = await page.evaluate(async (rowsSrc) => {
      const rows = eval(rowsSrc);
      const zal = state.deputies.find((d) => d.name === 'ZALIPKSI');
      state.nameAliases = { ZALIPSKI: zal.id, NOBODY: 'none' };
      await saveState();

      const result = importJakLeaveRows(rows, 'book.xlsx');
      const stored = validate(JSON.parse(localStorage.getItem('sm_state')));
      return {
        added: result.added,
        unknownReported: result.unknown.size,
        onDisk: Object.keys(stored.nameAliases || {}).sort().join(','),
      };
    }, ROWS);

    t.soft(kept.added >= 2,
      'the next import matches the name on its own, with nobody asked again',
      'added ' + kept.added);
    t.softEq(kept.unknownReported, 0,
      'and a name settled as somebody else stops being reported every week');
    t.softEq(kept.onDisk, 'NOBODY,ZALIPSKI', 'the answers survive the save', kept.onDisk);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- an alias to somebody who has left is dropped -----------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const cleaned = await page.evaluate(() => {
      const zal = state.deputies.find((d) => d.name === 'ZALIPKSI');
      state.nameAliases = { ZALIPSKI: zal.id, GONE: 'dep_nolongerhere', NOBODY: 'none' };
      const back = validate(JSON.parse(JSON.stringify(state)));
      return Object.keys(back.nameAliases).sort().join(',');
    });
    t.softEq(cleaned, 'NOBODY,ZALIPSKI',
      'an alias pointing at a deputy who has left is dropped, but "not one of ours" is kept',
      cleaned);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- nothing to do says so rather than opening an empty box -------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate(() => { askMatchNames(); });
    await page.waitForTimeout(200);
    const said = await page.evaluate(() => ({
      open: document.getElementById('modalOverlay').classList.contains('open'),
      notice: document.getElementById('notice').textContent,
    }));
    t.soft(!said.open, 'with no import behind it, no dialog opens');
    t.soft(/import or sync the leave book/i.test(said.notice),
      'it says what to do instead', said.notice);
    // The leave book is linked per shift now, so the message says which shift it means rather
    // than leaving somebody to guess which one they are looking at.
    t.soft(said.notice.includes('Day shift'),
      'and names the shift, because each one has its own leave book', said.notice);
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
