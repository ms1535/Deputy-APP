'use strict';
// The Today board is read standing up, in a hurry, by somebody who wants two things off it: who
// is not where they should be, and who can be sent out of the building. Everything else on the
// row is background.
//
// It used to print the word "regular" beside every deputy who was exactly where the schedule put
// them -- sixteen of them on a normal day -- so the two rows that mattered had to be picked out
// from a column of noise saying nothing. The Status column is for the exceptions. Being where you
// belong is not one.
//
// Certification went the other way. It was visible only as a button, and buttons do not print, so
// the roll call sheet carried out of the office could not answer "who can take this hospital
// watch". It now sits by the name, where it is true every day and cannot be crowded out by
// whatever happened today.

const { withApp, seed } = require('../lib');

const roster = seed({
  posts: [{ name: 'E5', min: 1 }, { name: 'Booking', min: 1 }],
  deputies: [
    { name: 'ALPHA', group: 'M/T', post: 'E5' },
    { name: 'BRAVO', group: 'M/T', post: 'Booking', certified: true },
    { name: 'CHARLIE', group: 'M/T' },
  ],
});

// Wednesday: M/T is off Monday and Tuesday, so all three are in.
const DAY = '2026-08-19';

const rowsOf = (page) => page.evaluate(() =>
  Array.from(document.querySelectorAll('#dayTable tbody tr')).map((tr) => {
    const td = tr.querySelectorAll('td');
    return {
      name: td[0].textContent.replace(/\s+/g, ' ').trim(),
      // Status is second from the end; the buttons are last, and a print-only cell sits in
      // between Today and Status, so counting from the front gets the wrong column.
      status: td[td.length - 2].textContent.replace(/\s+/g, ' ').trim(),
    };
  }));

exports.name = 'the board shows the exceptions and who can go out, and stays quiet about the rest';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; renderAll(); }, DAY);

    const rows = await rowsOf(page);
    const alpha = rows.find((r) => /ALPHA/.test(r.name));
    const bravo = rows.find((r) => /BRAVO/.test(r.name));

    // ---- the quiet majority ------------------------------------------------------------------
    t.softEq(alpha && alpha.status, '',
      'a deputy standing in their own post has nothing in Status');
    t.soft(!rows.some((r) => /regular/i.test(r.status)),
      'the word regular is not printed against anybody',
      JSON.stringify(rows.map((r) => r.status)));

    // ---- certification stays off the screen ---------------------------------------------------
    // The Outside run button already says who can take one -- it only appears for a certified
    // deputy -- so a word beside the name was a filter made visible for its own sake.
    const onScreen = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('#dayTable tbody tr td:first-child'));
      return cells.map((td) => Array.from(td.querySelectorAll('span'))
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => el.textContent.trim()).join(' '));
    });
    t.soft(!onScreen.some((c) => /cert/i.test(c)),
      'no certification marker on screen', JSON.stringify(onScreen));
    t.soft(bravo && /BRAVO/.test(bravo.name), 'the certified deputy is on the board all the same');

    // ---- and is on the sheet, where the button cannot follow ----------------------------------
    // The sheet is the roll call list, not this table: `#pane-today .tablewrap` is display:none
    // in print, so a marker put on the day table would never reach paper at all. Checking a
    // span's own computed display does not catch that -- display does not inherit, so a span
    // inside a hidden ancestor still reports `inline`. Read the roll call list itself.
    const onPaper = await page.evaluate(() => {
      const lines = Array.from(document.querySelectorAll('.rollcall .rc-list li'));
      const seen = {};
      lines.forEach((li) => {
        const name = li.querySelector('.rc-name');
        const cert = li.querySelector('.rc-cert');
        if (name) seen[name.firstChild.textContent.trim()] = !!cert;
      });
      return seen;
    });

    t.soft(onPaper.BRAVO === true,
      'the roll call sheet says who can be sent out of the building', JSON.stringify(onPaper));
    t.soft(onPaper.ALPHA === false,
      'and does not say it of a deputy who is not certified', JSON.stringify(onPaper));

    // The sheet has to be the one that actually prints.
    const sheetPrints = await page.evaluate(async () => {
      document.body.classList.add('mode-rollcall');
      const el = document.querySelector('.rollcall');
      const visible = () => el.getClientRects().length > 0;
      return { screen: visible() };
    });
    t.soft(sheetPrints.screen === false,
      'the roll call sheet stays off the screen, where the button already answers it');

    // It has to survive the row being an exception, because that is the row it is wanted on.
    await page.evaluate(() => {
      const bravo = state.deputies.find((d) => d.name === 'BRAVO');
      dayRecord(current.date, true).moves[bravo.id] = state.posts.find((p) => p.name === 'E5').id;
      renderAll();
    });
    const moved = (await rowsOf(page)).find((r) => /BRAVO/.test(r.name));
    t.soft(moved && /moved/i.test(moved.status), 'a moved deputy says so in Status',
      moved && moved.status);

    const movedOnPaper = await page.evaluate(() => {
      const li = Array.from(document.querySelectorAll('.rollcall .rc-list li'))
        .find((x) => /BRAVO/.test(x.textContent));
      return li ? { cert: !!li.querySelector('.rc-cert'),
                    note: (li.querySelector('.rc-note') || {}).textContent || '' } : null;
    });
    t.soft(movedOnPaper && movedOnPaper.cert,
      'a certified deputy who was moved still prints as certified -- what happened today does not '
      + 'crowd out the one thing the sheet is asked', JSON.stringify(movedOnPaper));
    t.soft(movedOnPaper && /moved/i.test(movedOnPaper.note),
      'and the sheet says they were moved as well', JSON.stringify(movedOnPaper));

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the name and its tags do not come apart across two lines ------------------------------
  // One deputy wearing the assigned tag underneath their name while everybody else wore it
  // alongside was the whole complaint. It is one cell and it stays on one line.
  await withApp(base, { init: roster, viewport: { width: 900, height: 900 } },
    async (page, pageErrors) => {
      await page.evaluate((d) => { current.date = d; renderAll(); }, DAY);

      const out = await page.evaluate(() => {
        const cells = Array.from(document.querySelectorAll('#dayTable tbody tr td:first-child'));
        return cells.map((td) => {
          // Where the name itself sits, and where each tag sits. On one line they share a top
          // edge; a tag that has dropped underneath does not.
          const range = document.createRange();
          range.selectNodeContents(td.firstChild);
          const nameTop = Math.round(range.getBoundingClientRect().top);
          // Only the ones actually on screen -- a print-only marker has no box to compare.
          const tagTops = Array.from(td.querySelectorAll('span'))
            .filter((el) => getComputedStyle(el).display !== 'none')
            .map((el) => Math.round(el.getBoundingClientRect().top));
          return {
            text: td.textContent.replace(/\s+/g, ' ').trim(),
            nowrap: getComputedStyle(td).whiteSpace === 'nowrap',
            dropped: tagTops.filter((top) => Math.abs(top - nameTop) > 6).length,
            tags: tagTops.length,
          };
        });
      });

      t.soft(out.every((c) => c.nowrap), 'every name cell keeps its tags on the line with the name');
      t.soft(out.some((c) => c.tags > 0), 'there are tags to keep there',
        JSON.stringify(out.map((c) => c.text)));
      t.soft(out.every((c) => c.dropped === 0),
        'and not one of them has dropped underneath the name',
        JSON.stringify(out.filter((c) => c.dropped).map((c) => c.text)));
      t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
    });

  // ---- a long name does not run into the post it is standing in -------------------------------
  // K HENLEY-HOLTMAN plus the cert marker outgrows the name column, and the post used to start
  // hard against it: "certJK-B5", which reads as one word on a sheet somebody is calling out.
  await withApp(base, {
    init: seed({
      posts: [{ name: 'JK-B5', min: 1 }],
      deputies: [
        { name: 'K HENLEY-HOLTMAN', group: 'M/T', post: 'JK-B5', certified: true },
        { name: 'ALPHA', group: 'M/T', post: 'JK-B5' },
      ],
    }),
  }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; renderAll(); }, DAY);

    const gaps = await page.evaluate(() => {
      document.body.classList.add('mode-rollcall');
      const el = document.querySelector('.rollcall');
      el.style.display = 'block';
      const out = Array.from(el.querySelectorAll('.rc-list li')).map((li) => {
        const name = li.querySelector('.rc-name');
        const post = li.querySelector('.rc-post');
        if (!name || !post) return null;
        // Where the ink ends, not where the box does: box-sizing is border-box, so the padding
        // that makes the gap sits inside the element's rect and measuring the box reads zero.
        const ink = document.createRange();
        ink.selectNodeContents(name);
        return {
          who: name.textContent.replace(/\s+/g, ' ').trim(),
          gap: Math.round(post.getBoundingClientRect().left - ink.getBoundingClientRect().right),
        };
      }).filter(Boolean);
      el.style.display = '';
      return out;
    });

    const long = gaps.find((g) => /HENLEY/.test(g.who));
    t.soft(long && long.gap >= 2,
      'a long name keeps a gap before the post, so cert and the post are not read as one word',
      JSON.stringify(long));
    t.soft(gaps.every((g) => g.gap >= 2),
      'and so does every other line', JSON.stringify(gaps));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- the post tiles read the same way -------------------------------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; renderAll(); }, DAY);
    const tiles = await page.evaluate(() =>
      document.querySelector('.posts') ? document.querySelector('.posts').textContent : '');
    t.soft(!/regular/i.test(tiles),
      'a deputy standing in their own post is not labelled on the tile either');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
