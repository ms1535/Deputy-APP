'use strict';
// The eDocs export cannot be fetched -- eDocs needs a login and this app makes no external
// requests -- so somebody presses Export every morning. What can be taken off them is everything
// after that: the file goes in the linked folder and the app finds it.
//
// The obstacle is the filename. eDocs writes the window it covers into the name, so this
// morning's pull is Calendar_List_90126__120126.xlsx where yesterday's was
// Calendar_List_82126__111526.xlsx. A link made to an exact name is stale by the next morning,
// which is the point at which a supervisor stops linking it and goes back to importing by hand.
//
// So the link remembers the part of the name that does not move, and reads the newest file that
// still reduces to it. The half of this that matters most is the half that does NOT match: the
// leave book sitting in the same folder must never be picked up as though it were the pull.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }],
  deputies: [{ name: 'ALPHA', group: 'M/T', slot: 1 }],
});

exports.name = 'a linked folder yields this morning\'s eDocs export without anybody renaming it';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    // ---- what is remembered ---------------------------------------------------------------------
    /* What comes back is a comparison key, not a display name: folded to lower case with
       underscores read as spaces. That is deliberate -- the same export saved by hand can come
       back as "Calendar List", and a key that says those are different files sends a supervisor
       back to importing by hand for a reason nobody could see. */
    const stems = await page.evaluate(() => ({
      today: linkedFileStem('Calendar_List_82126__111526.xlsx'),
      tomorrow: linkedFileStem('Calendar_List_90126__120126.xlsx'),
      spaced: linkedFileStem('Calendar List 90126__120126.xlsx'),
      book: linkedFileStem('2026_Leave_Book.xlsx'),
      aco: linkedFileStem('Aco Leave Book.xlsx'),
      grid: linkedFileStem('eDocsGridViewExport.xlsx'),
    }));

    t.softEq(stems.today, 'calendar list', 'the dates are dropped off the export name');
    t.softEq(stems.tomorrow, 'calendar list',
      'so two pulls taken on different days reduce to the same thing');
    t.softEq(stems.spaced, 'calendar list',
      'and so does the same export saved with spaces instead of underscores');
    t.softEq(stems.book, '2026 leave book',
      'a name that opens with a year is left whole -- there is nothing moving about it');
    t.softEq(stems.aco, 'aco leave book', 'and so is a name with no digits in it at all');
    t.softEq(stems.grid, 'edocsgridviewexport', 'including the other export eDocs offers');

    // ---- which file gets read -------------------------------------------------------------------
    const picked = await page.evaluate(async () => {
      const folder = (files) => ({
        entries: async function* entries() {
          for (const f of files) {
            yield [f.name, { kind: 'file', name: f.name,
              getFile: async () => ({ name: f.name, lastModified: f.at }) }];
          }
        },
        getFileHandle: async (n) => {
          const f = files.find((x) => x.name === n);
          if (!f) throw Object.assign(new Error('gone'), { name: 'NotFoundError' });
          return { name: n };
        },
      });

      // Yesterday's pull, this morning's pull, the leave book, and Excel's lock file.
      const shed = folder([
        { name: 'Calendar_List_82126__111526.xlsx', at: 2000 },
        { name: 'Calendar_List_90126__120126.xlsx', at: 9000 },
        { name: '2026_Leave_Book.xlsx', at: 9500 },
        { name: '~$Calendar_List_90126__120126.xlsx', at: 9900 },
      ]);

      const asExport = await pickLinkedWorkbook(shed,
        'Calendar_List_82126__111526.xlsx', 'Calendar_List');
      const asBook = await pickLinkedWorkbook(shed, '2026_Leave_Book.xlsx', '2026_Leave_Book');

      // Nothing left that reduces to the stem: the exact name is asked for, so the failure that
      // follows is the honest "it is not in the folder any more" rather than a silent wrong file.
      let fellBack = '';
      try {
        await pickLinkedWorkbook(folder([{ name: '2026_Leave_Book.xlsx', at: 1 }]),
          'Calendar_List_82126__111526.xlsx', 'Calendar_List');
      } catch (e) { fellBack = e.name; }

      return { export: asExport.name, book: asBook.name, fellBack };
    });

    t.softEq(picked.export, 'Calendar_List_90126__120126.xlsx',
      'the newest pull is read, not the one that happened to be chosen when the link was made');
    t.softEq(picked.book, '2026_Leave_Book.xlsx',
      'and a folder linked to the leave book still reads the leave book, with a pull sitting '
      + 'right beside it');
    t.softEq(picked.fellBack, 'NotFoundError',
      'when nothing matches it asks for the name it was given rather than reading something else');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
