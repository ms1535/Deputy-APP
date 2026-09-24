'use strict';
// "It would be nice to be able to print out Viapath/Archibus entries that aren't fixed, and can
//  be seen if someone doesn't want to use the app."
//
// A dead phone and an open work order are the two things a relief gets asked about at the door,
// and both lived only inside this screen. A deputy who does not open the app -- and there are
// some, and they are not wrong to -- had no way of knowing what was already reported. So it
// gets reported again, or nobody reports it at all because everyone assumes it is in hand.
//
// One sheet, both lists, pinned to the board or dropped in the logbook. Two things a printed
// page has to do that a screen does not:
//
//   say "none" out loud -- an absent section on paper could equally mean nothing is out or
//   that somebody tore the bottom off, and the sheet has to be trustable at a glance;
//
//   carry its own timestamp and say it is a snapshot -- paper does not update itself, and the
//   moment it is pinned up it starts going out of date.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

const OPEN_ITEMS = () => {
  document.getElementById('postInput').value = 'E5';
  document.getElementById('officerInput').value = 'Dep. Smith #402';
  viapathIssues = [
    { id: 1, cell: '4B', place: '', item: 'PHONE', fault: 'no dial tone',
      atMs: Date.now() - 5 * 86400000, ticket: 'VP-77120' },
    { id: 2, cell: '', place: 'DAYROOM', item: 'VIDEO', fault: 'screen stays black',
      atMs: Date.now() - 95 * 60000, ticket: '' },
  ];
  archibusJobs = [
    { id: 3, wo: 'WO-40912', what: 'dryer not heating', cell: '', place: 'LAUNDRY',
      atMs: Date.now() - 6 * 86400000, note: 'parts on order' },
  ];
};

const print = (page, setup) => page.evaluate(async (src) => {
  window.__printed = 0;
  window.print = () => { window.__printed++; };
  if (src) eval('(' + src + ')')();
  await printOpenRepairs();   // asks "Did it print?" before the log line (spec 65)
  const el = document.getElementById('printSheet');
  return {
    printed: window.__printed,
    html: el.innerHTML,
    text: el.textContent.replace(/\s+/g, ' ').trim(),
    rows: Array.from(el.querySelectorAll('tbody tr')).map((r) => ({
      cells: Array.from(r.querySelectorAll('td')).map((c) => c.textContent.trim()),
      old: r.classList.contains('old'),
    })),
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, setup ? setup.toString() : null);

exports.name = 'the sheet you can pin to the board';

exports.run = async (base, t) => {
  // ---- What is out, on paper -----------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const out = await print(page, OPEN_ITEMS);

    t.eq(out.printed, 1, 'pressing it puts the print dialog up, once');
    t.soft(/^E5 — Out of Service/.test(out.text),
      'the unit is the first thing on it, because these get pinned up side by side', out.text);
    t.soft(/Printed .*Dep\. Smith #402/.test(out.text),
      'with when and by whom, so a stale sheet can be spotted', out.text);
    t.soft(/3 items open/.test(out.text), 'and how many are on it', out.text);

    // Both lists, and named so nobody has to know what "Viapath" or "Archibus" mean to find
    // the one they want.
    t.soft(/Inmate phones .*video visit screens — Viapath/.test(out.text),
      'the phones section says what it holds as well as who owns it', out.text);
    t.soft(/Maintenance — Archibus work orders/.test(out.text),
      'and so does the maintenance one', out.text);

    t.eq(out.rows.length, 3, 'every open item is a row');
    const phone = out.rows.find((r) => /4B/.test(r.cells[0]));
    t.soft(phone && /Inmate phone/.test(phone.cells[1]) && /no dial tone/.test(phone.cells[2]),
      'a phone row carries where it is and what is wrong with it', JSON.stringify(phone));
    t.soft(phone && /VP-77120/.test(phone.cells[5]),
      "and Viapath's own ticket number, which is what a chase quotes", JSON.stringify(phone));
    t.soft(phone && /5d/.test(phone.cells[4]),
      'and how long it has been out, which is the thing that gets asked', JSON.stringify(phone));

    const wo = out.rows.find((r) => /LAUNDRY/.test(r.cells[0]));
    t.soft(wo && /dryer not heating/.test(wo.cells[1]) && /WO-40912/.test(wo.cells[2]),
      'a work order row carries what it is for and its number', JSON.stringify(wo));
    t.soft(wo && /parts on order/.test(wo.cells[5]),
      'and whatever was last heard about it', JSON.stringify(wo));

    // The unit's printer is black and white, so age cannot be a colour.
    t.soft(phone && phone.old, 'something out five days is marked');
    t.soft(wo && wo.old, 'and so is a work order open six');
    const fresh = out.rows.find((r) => /DAYROOM/.test(r.cells[0]));
    t.soft(fresh && !fresh.old, 'but something reported this afternoon is not');

    // Paper does not update itself.
    t.soft(/snapshot, not the record/.test(out.text),
      'the sheet says what it is, because it starts going out of date the moment it is pinned up',
      out.text);
    t.soft(/needs putting into the app so the next shift sees it/.test(out.text),
      'and says where the real record is', out.text);
    t.soft(/Checked by/.test(out.text) && /ps-write/.test(out.html),
      'with somewhere to sign it off by hand, since that is what happens to a sheet on a board');

    t.soft(/OUT OF SERVICE SHEET PRINTED: 2 phone\/screen, 1 work order/
      .test(out.events.join('|')),
      'and the log records that a sheet went out and what was on it', out.events.slice(-1)[0]);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Nothing out ----------------------------------------------------------------------------
  // The version that has to be printable too: "as of this time, nothing is out" is a useful
  // thing to pin up, and a missing section is not the same statement.
  await withApp(base, { init: seeded() }, async (page) => {
    const out = await print(page, () => {
      document.getElementById('postInput').value = 'E5';
      viapathIssues = []; archibusJobs = [];
    });
    t.eq(out.printed, 1, 'it still prints with nothing out');
    t.eq(out.rows.length, 0, 'with no rows');
    t.soft(/None reported out/.test(out.text),
      'but it says so in the phones section rather than leaving a gap', out.text);
    t.soft(/No work orders open from this post/.test(out.text),
      'and in the maintenance one', out.text);
    t.soft(/0 items open/.test(out.text), 'and counts nought out loud, because this is paper',
      out.text);
  });

  // ---- It is a sheet of paper, not a screenshot of the app -------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await print(page, OPEN_ITEMS);
    const look = await page.evaluate(async () => {
      const el = document.getElementById('printSheet');
      const onScreen = getComputedStyle(el).display;
      return { onScreen };
    });
    t.eq(look.onScreen, 'none', 'nothing about it is on the screen -- it exists only on paper');

    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => {
      const el = document.getElementById('printSheet');
      const cs = getComputedStyle(el);
      // Everything that is not the sheet has to be out of the way, or the app's dark panels
      // come out as pages of black.
      const others = Array.from(document.body.children)
        .filter((c) => c.id !== 'printSheet')
        .filter((c) => getComputedStyle(c).display !== 'none');
      return { display: cs.display, colour: cs.color, others: others.map((o) => o.id || o.className) };
    });
    t.soft(printed.display === 'block', 'and appears when the page is printed', printed.display);
    t.soft(printed.colour === 'rgb(0, 0, 0)', 'in black, not the app\'s screen colours',
      printed.colour);
    t.eq(printed.others.length, 0,
      `and nothing else goes to the printer -- ${JSON.stringify(printed.others)}`);
    await page.emulateMedia({ media: 'screen' });
  });

  // A name typed into the post box with nothing in it should not print a blank heading.
  await withApp(base, { init: seeded() }, async (page) => {
    const out = await print(page, () => {
      document.getElementById('postInput').value = '';
      viapathIssues = []; archibusJobs = [];
    });
    t.soft(/Unit not set/.test(out.text),
      'an unnamed post says so rather than printing a heading that starts with a dash', out.text);
  });
};
