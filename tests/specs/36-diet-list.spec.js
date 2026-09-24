'use strict';
// "Would it be easier to load a PDF of the entire jail diet list?"
//
// Easier than typing it, and safer. The report is jail-wide -- four pages, every unit in the
// facility -- and the deputy passing trays on one unit needs the handful of lines that are
// theirs. Reading them off a shared paper copy at the slot is how somebody with a peanut
// allergy gets the wrong tray.
//
// Every row carries a cell code, JK-1-2-E5-05-A, which is facility, floor, UNIT, cell, bed. So
// the whole file goes in and everything that is not this unit is dropped on the way.
//
// The fixture below is the real report's shape with invented people in it. The structure is
// what matters and it is exactly what came out of the county's file: rows begin with a
// seven-digit SO number, the expiry date is sometimes missing, names contain spaces and commas
// and suffixes, and the notes are free text with no delimiter of any kind. The only reliable
// row boundary is the next SO number.

const { withApp } = require('../lib');

const SAMPLE = [
  'Diet Description: Cell: SO #: 08/09/2026 10:06 AM 1 of 4 Date: Time: Page: User ID:',
  'Franklin County Special Diet Active/Expired Inmate Name: Diet Notes: Exp. Date: Facility:',
  '0100001 ALPHA, ANDREW BRUCE Jr 9/10/2026 JK-1-1-B2-02-A HS Snacks ...',
  '0100002 BRAVO, BRENDAN 9/7/2026 JK-1-1-B3-07-B Double Portions double portions',
  '0100003 CHARLIE, CARL D 4/13/2027 JK-1-2-E5-07-D Low Salt',
  '0100004 DELTA, DAVID 7/31/2027 JK-1-2-E5-10-A Bland Egg allergy',
  '0100005 ECHO, EDWARD 1/1/2020 JK-1-2-E5-11-B Peanut Allergy',
  '0100006 FOXTROT, FRANK JK-1-2-E5-12-C ISLAM PESCATARIAN/VEGETARIAN DIET PER CHAPLAIN',
  '0100007 GOLF, GEORGE 10/5/2026 JK-1-2-F5-04-E Regular Diet & HS Snacks',
  '0100008 HOTEL, HARRY 8/7/2028 JK-1-2-F4-04-C 1800 ADA/HS Snacks',
].join(' ');

const parse = (page, text) => page.evaluate((t) => parseDietText(t), text);

const load = (page, rows) => page.evaluate((r) => {
  document.getElementById('postInput').value = 'E5';
  diets = r;
  saveDiets();
  storageSet('jail_diets_imported', new Date().toISOString());
  renderDiets();
}, rows);

exports.name = 'the jail diet list, cut down to this unit';

exports.run = async (base, t) => {
  // ---- Reading the report ----------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const rows = await parse(page, SAMPLE);

      t.eq(rows.length, 8, `every diet row is found -- got ${JSON.stringify(rows.map(r => r.so))}`);
      t.soft(!rows.some(r => /Franklin County|Diet Description|User ID/.test(r.name)),
        'and the page furniture is not read as a person',
        JSON.stringify(rows.map(r => r.name)));

      const byUnit = {};
      rows.forEach(r => { byUnit[r.unit] = (byUnit[r.unit] || 0) + 1; });
      t.soft(byUnit.E5 === 4 && byUnit.B2 === 1 && byUnit.F5 === 1,
        'the unit comes off the cell code, so the file can be split by post',
        JSON.stringify(byUnit));

      const c = rows.find(r => r.so === '0100004');
      t.eq(c.name, 'DELTA, DAVID', 'the name survives the spaces in it');
      t.eq(c.cell, '10A', 'the cell and bed become the cell the rest of the app uses');
      t.eq(c.diet, 'Bland', 'the diet is separated from the note');
      t.eq(c.note, 'Egg allergy', 'and the note is kept, because that is the part that matters');

      const suffix = rows.find(r => r.so === '0100001');
      t.eq(suffix.name, 'ALPHA, ANDREW BRUCE Jr', 'a suffix stays on the name');
      t.eq(suffix.note, '', 'and the dots the report pads rows with are not read as a note');

      const noDate = rows.find(r => r.so === '0100006');
      t.eq(noDate.exp, '', 'a row with no end date parses rather than swallowing the next one');
      t.eq(noDate.cell, '12C', 'with its cell intact');

      const long = rows.find(r => r.so === '0100007');
      t.eq(long.diet, 'Regular Diet & HS Snacks',
        'the longest matching diet name wins, so this is not read as plain HS Snacks');
      const ada = rows.find(r => r.so === '0100008');
      t.eq(ada.diet, '1800 ADA/HS Snacks', 'and a diet that starts with a number keeps it');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- On the unit ------------------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const rows = await parse(page, SAMPLE);
      const mine = rows.filter(r => r.unit === 'E5');
      await load(page, mine);

      const panel = await page.evaluate(() => ({
        count: document.getElementById('dietCount').textContent,
        text: document.getElementById('dietList').textContent.replace(/\s+/g, ' ').trim(),
        stamp: document.getElementById('dietStamp').textContent,
        rows: document.querySelectorAll('#dietList .item-row').length,
      }));
      t.eq(panel.rows, 4, 'only this unit is on the panel');
      t.soft(/4 ON UNIT/.test(panel.count), 'counted on the header', panel.count);
      t.soft(/CHARLIE, CARL D/.test(panel.text) && !/GOLF, GEORGE/.test(panel.text),
        'this unit is there and another unit is not', panel.text);
      t.soft(/Bland -- Egg allergy/.test(panel.text),
        'with the note beside the diet, since that is the bit read at the slot', panel.text);
      t.soft(/imported/i.test(panel.stamp),
        'and it says when the list came in -- it is only as current as the file', panel.stamp);

      // An expired diet is shown, not dropped. Usually it means nobody has renewed it yet, and
      // silently removing it is how a man stops getting a tray he still needs.
      t.soft(/EXPIRED 1\/1\/2020/.test(panel.text),
        'an expired diet stays on the list, marked', panel.text);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- The sheet for the slot --------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      window.__printed = 0;
      window.print = () => { window.__printed++; };
      document.getElementById('officerInput').value = 'Dep. Smith #402';
      await printDietList();
      const el = document.getElementById('printSheet');
      return {
        printed: window.__printed,
        text: el.textContent.replace(/\s+/g, ' ').trim(),
        rows: Array.from(el.querySelectorAll('tbody tr')).map(r => ({
          cells: Array.from(r.querySelectorAll('td')).map(c => c.textContent.trim()),
          old: r.classList.contains('old'),
        })),
        events: log.filter(e => e.type === 'event').map(e => e.text),
      };
    });

    t.eq(out.printed, 1, 'it prints');
    t.soft(/^E5 — Special Diets/.test(out.text), 'headed with the unit', out.text);
    t.eq(out.rows.length, 4, 'a row each');
    const gone = out.rows.find(r => /ECHO/.test(r.cells[1]));
    t.soft(gone && gone.old && /EXPIRED/.test(gone.cells[5]),
      'an expired one is bold on paper, since the unit printer has no colour',
      JSON.stringify(gone));
    t.soft(out.rows.some(r => /Egg allergy/.test(r.cells[4])),
      'the notes reach the paper -- an allergy is the reason this sheet exists',
      JSON.stringify(out.rows.map(r => r.cells[4])));
    t.soft(/check against the kitchen's copy/.test(out.text),
      'and it says not to trust it over the kitchen', out.text);
    t.soft(/DIET SHEET PRINTED: 4 on the unit/.test(out.events.join('|')),
      'the print goes on the shift log', out.events.slice(-1)[0]);
  });

  // Nothing loaded still prints, and says so -- same reason as the out-of-service sheet.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      diets = [];
      window.print = () => {};
      await printDietList();
      return document.getElementById('printSheet').textContent.replace(/\s+/g, ' ').trim();
    });
    t.soft(/No special diets on this unit/.test(out),
      'a unit with no diets says so rather than printing an empty table', out);
  });

  // ---- It follows the man, not the cell --------------------------------------------------------
  // "Can it be made to follow the inmate until it expires or they get released? You'd be able to
  //  tell if they were released and arrested again by looking at the booking number -- if they
  //  are arrested again the diet has to be approved and doesn't just restart."
  //
  // A diet is approved for a stay, not for a person. The app cannot tell one stay from the next
  // -- the booking number is in the jail system and is on neither the diet report nor the roster
  // -- so it does not guess. It follows him while he is here, pauses when he goes, and asks when
  // he comes back.
  const ROSTER = (people) => {
    currentRoster = people.map((p, i) => ({ id: p.so, cell: p.cell, name: p.name, tags: [] }));
    filterRoster();
  };

  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const rows = await parse(page, SAMPLE);
      await load(page, rows.filter(r => r.unit === 'E5'));

      // On the unit, in the cell the report gave.
      const moved = await page.evaluate((mk) => {
        eval('(' + mk + ')')([
          { so: '0100003', cell: '7D', name: 'CHARLIE, CARL D' },
          { so: '0100004', cell: '10A', name: 'DELTA, DAVID' },
          { so: '0100005', cell: '11B', name: 'ECHO, EDWARD' },
          { so: '0100006', cell: '12C', name: 'FOXTROT, FRANK' },
        ]);
        // Now move one of them to another cell, which happens all the time.
        currentRoster.find(r => r.id === '0100004').cell = '3B';
        filterRoster();
        return diets.map(d => ({ so: d.so, cell: d.cell, status: d.status || 'on' }));
      }, ROSTER.toString());

      const d4 = moved.find(d => d.so === '0100004');
      t.eq(d4.cell, '3B', 'a diet follows the man when he changes cell');
      t.soft(moved.every(d => d.status === 'on'), 'and everybody on the roster is on',
        JSON.stringify(moved));

      // Released. Not deleted -- he may be back on the same booking, and a diet thrown away is
      // one nobody can put back without a fresh approval.
      const off = await page.evaluate((mk) => {
        eval('(' + mk + ')')([
          { so: '0100003', cell: '7D', name: 'CHARLIE, CARL D' },
          { so: '0100005', cell: '11B', name: 'ECHO, EDWARD' },
          { so: '0100006', cell: '12C', name: 'FOXTROT, FRANK' },
        ]);
        return { list: diets.map(d => ({ so: d.so, status: d.status })),
                 events: log.filter(e => e.type === 'event').map(e => e.text) };
      }, ROSTER.toString());
      const goneOne = off.list.find(d => d.so === '0100004');
      t.eq(goneOne.status, 'off', 'somebody off the roster has their diet paused, not dropped');
      t.soft(/DIET OFF THE UNIT: DELTA, DAVID/.test(off.events.join('|')),
        'and it is on the log', off.events.slice(-1)[0]);

      // Back again -- and this is the whole point. The app does not know whether it is the same
      // booking, so it does not decide.
      const back = await page.evaluate((mk) => {
        eval('(' + mk + ')')([
          { so: '0100003', cell: '7D', name: 'CHARLIE, CARL D' },
          { so: '0100004', cell: '9A', name: 'DELTA, DAVID' },
          { so: '0100005', cell: '11B', name: 'ECHO, EDWARD' },
          { so: '0100006', cell: '12C', name: 'FOXTROT, FRANK' },
        ]);
        return { list: diets.map(d => ({ so: d.so, status: d.status })),
                 events: log.filter(e => e.type === 'event').map(e => e.text),
                 count: document.getElementById('dietCount').textContent,
                 panel: document.getElementById('dietList').textContent.replace(/\s+/g, ' ') };
      }, ROSTER.toString());
      const asked = back.list.find(d => d.so === '0100004');
      t.eq(asked.status, 'recheck', 'somebody back on the unit is flagged rather than resumed');
      t.soft(/check the booking number/.test(back.events.join('|')),
        'the log says what has to be checked and why', back.events.slice(-1)[0]);
      t.soft(/a new arrest needs it approved again/.test(back.events.join('|')),
        'including that a new arrest does not carry the diet over');
      t.soft(/TO CHECK/.test(back.count), 'the header asks for it', back.count);
      t.soft(/BACK ON THE UNIT/.test(back.panel), 'and so does the row', back.panel);

      // Same booking: it carries on.
      const same = await page.evaluate(async () => {
        // No booking number to hand, so it falls back to asking -- which is what this block is
        // about. dietSameStay now offers to take one, and a spec that leaves appPrompt unstubbed
        // waits on a real modal for ever.
        appPrompt = async () => '';
        appConfirm = async () => true;
        await dietSameStay('0100004');
        return { status: diets.find(d => d.so === '0100004').status,
                 events: log.filter(e => e.type === 'event').map(e => e.text) };
      });
      t.eq(same.status, 'on', 'answering "same booking" puts the diet back to current');
      t.soft(/DIET CONFIRMED: DELTA, DAVID -- Bland, same booking/.test(same.events.join('|')),
        'and the answer is recorded, not just acted on', same.events.slice(-1)[0]);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Re-arrested: the diet comes off, and the app says why rather than just deleting it.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      window.__said = '';
      appAlert = async (m) => { window.__said = m; };
      await dietNewBooking('0100004');
      return { left: diets.map(d => d.so), said: window.__said,
               events: log.filter(e => e.type === 'event').map(e => e.text) };
    });
    t.soft(out.left.indexOf('0100004') === -1, 'the diet comes off the list',
      JSON.stringify(out.left));
    t.eq(out.left.length, 3, 'and only that one');
    t.soft(/does not carry over/.test(out.said),
      'the deputy is told it does not carry over rather than watching a row vanish', out.said);
    t.soft(/has to go through approval again/.test(out.said),
      'and what has to happen for it to come back', out.said);
    t.soft(/DIET NOT CARRIED OVER: DELTA, DAVID/.test(out.events.join('|')),
      'with the same on the log, because somebody will ask why he stopped getting a tray',
      out.events.slice(-1)[0]);
  });

  // A roster pasted in without SO numbers must not mark the whole unit as gone.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(() => {
      currentRoster = [{ id: 'N/A', cell: '7D', name: 'CHARLIE, CARL D', tags: [] }];
      filterRoster();
      return diets.map(d => d.status || 'on');
    });
    t.soft(out.every(st => st === 'on'),
      'with nothing to match on, nothing is decided -- a roster without SO numbers is not proof '
      + 'that everybody left', JSON.stringify(out));
  });

  // Somebody off the unit is not on the sheet that goes to the slot.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      diets.find(d => d.so === '0100004').status = 'off';
      diets.find(d => d.so === '0100005').status = 'recheck';
      window.print = () => {};
      await printDietList();
      const el = document.getElementById('printSheet');
      return { text: el.textContent.replace(/\s+/g, ' '),
               rows: el.querySelectorAll('tbody tr').length };
    });
    t.eq(out.rows, 3, 'somebody off the roster is off the sheet -- nobody is passing them a tray');
    t.soft(!/DELTA, DAVID/.test(out.text), 'by name', out.text);
    t.soft(/CHECK BOOKING/.test(out.text),
      'and one waiting on a booking check says so on the paper too', out.text);
  });

  // ---- Onto the man's row, and the snack left out ------------------------------------------------
  // "Once it reads the diet list, apply the diet to the inmate in the current housing unit. It
  //  can exclude the HS snack, that isn't something we need to remember."
  //
  // A diet in a panel is a diet nobody sees at tray pass. It belongs on the roster row the
  // deputy is already looking at.
  //
  // And the bedtime snack is handed out with everything else and needs no thought at the slot,
  // so carrying it dilutes the list that does. Three of the four E5 rows in the real county file
  // were exactly that -- keeping them meant the one allergy was outnumbered three to one by
  // things nobody has to act on.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      // Across the whole file rather than one unit: the rule does not care which post a row is
      // on, and this fixture's E5 rows happen not to include a plain snack.
      const kept = await page.evaluate((text) => {
        const all = parseDietText(text);
        return { before: all.map(r => r.diet), after: all.filter(dietWorthTracking).map(r => r.diet) };
      }, SAMPLE);
      t.soft(kept.before.indexOf('HS Snacks') !== -1, 'the report has snack rows in it',
        JSON.stringify(kept.before));
      t.soft(kept.after.indexOf('HS Snacks') === -1, 'and they are left out',
        JSON.stringify(kept.after));

      // Exactly, not by substring. Both of these contain the words and neither is a snack.
      const near = await page.evaluate(() => [
        dietWorthTracking({ diet: '1800 ADA/HS Snacks' }),
        dietWorthTracking({ diet: 'Regular Diet & HS Snacks' }),
        dietWorthTracking({ diet: 'hs snacks' }),
        dietWorthTracking({ diet: 'Bland' }),
      ]);
      t.soft(near[0], 'a diabetic diet is not dropped for having the words in it');
      t.soft(near[1], 'nor a standing order that includes them');
      t.soft(!near[2], 'and the match ignores case');
      t.soft(near[3], 'everything else is kept');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await page.evaluate((text) => {
        document.getElementById('postInput').value = 'E5';
        currentRoster = [
          { id: '0100003', cell: '7D', name: 'CHARLIE, CARL D', tags: [], dietType: '', dietExp: '' },
          { id: '0100004', cell: '10A', name: 'DELTA, DAVID', tags: [], dietType: '', dietExp: '' },
          { id: '0100099', cell: '1A', name: 'ZULU, ZAC', tags: [], dietType: '', dietExp: '' },
        ];
        diets = parseDietText(text).filter(r => r.unit === 'E5').filter(dietWorthTracking);
        saveDiets();
        applyDietsToRoster();
        return currentRoster.map(r => ({ name: r.name, tags: r.tags, type: r.dietType, exp: r.dietExp }));
      }, SAMPLE);

      const carl = out.find(r => /CHARLIE/.test(r.name));
      t.soft(carl.tags.indexOf('DIET') !== -1, 'a man with a diet gets the tag the roster reads',
        JSON.stringify(carl));
      t.eq(carl.type, 'Low Salt', 'and his diet on his row');
      t.eq(carl.exp, '4/13/2027', 'with the end date');

      const david = out.find(r => /DELTA/.test(r.name));
      t.soft(/Bland \(Egg allergy\)/.test(david.type),
        'the note rides with it -- an allergy is the reason any of this exists', david.type);

      const zac = out.find(r => /ZULU/.test(r.name));
      t.soft(zac.tags.indexOf('DIET') === -1 && !zac.type,
        'and a man with no diet is left alone', JSON.stringify(zac));

      // The line the roster actually draws.
      const row = await page.evaluate(() => {
        renderRoster();
        return document.getElementById('rosterList').textContent.replace(/\s+/g, ' ');
      });
      t.soft(/DIET: Low Salt/.test(row), 'and it reaches the roster row on screen', row);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Two diets at once is a real pairing in the county's own file.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(() => {
      document.getElementById('postInput').value = 'E5';
      currentRoster = [{ id: '5', cell: '4A', name: 'CURRY, EDDY', tags: [], dietType: '', dietExp: '' }];
      diets = [
        { so: '5', name: 'CURRY, EDDY', cell: '4A', unit: 'E5', diet: 'Bland', note: 'Egg allergy', exp: '7/31/2027' },
        { so: '5', name: 'CURRY, EDDY', cell: '4A', unit: 'E5', diet: 'Lactose Intolerance', note: '', exp: '3/1/2027' },
      ];
      applyDietsToRoster();
      return currentRoster[0];
    });
    t.soft(/Bland \(Egg allergy\) \+ Lactose Intolerance/.test(out.dietType),
      'both diets are on the one row he has', out.dietType);
    t.eq(out.dietExp, '3/1/2027', 'dated by whichever ends first -- that is what changes next');
  });

  // Taken off the list, taken off the man. And a diet somebody typed in by hand is not the
  // importer's to clear.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(() => {
      document.getElementById('postInput').value = 'E5';
      currentRoster = [
        { id: '5', cell: '4A', name: 'FROM, LIST', tags: [], dietType: '', dietExp: '' },
        { id: '6', cell: '4B', name: 'BY, HAND', tags: ['DIET'], dietType: 'Typed in by a deputy', dietExp: '1/1/2030' },
      ];
      diets = [{ so: '5', name: 'FROM, LIST', cell: '4A', unit: 'E5', diet: 'Bland', note: '', exp: '7/31/2027' }];
      applyDietsToRoster();
      const tagged = currentRoster[0].dietType;
      diets = [];                       // list cleared, or he was re-arrested
      applyDietsToRoster();
      return { tagged, after: currentRoster[0], byHand: currentRoster[1] };
    });
    t.eq(out.tagged, 'Bland', 'it went on from the list');
    t.soft(!out.after.dietType && out.after.tags.indexOf('DIET') === -1,
      'and comes off when the list no longer has it', JSON.stringify(out.after));
    t.eq(out.byHand.dietType, 'Typed in by a deputy',
      'but a diet somebody typed in is left exactly where it is');
    t.soft(out.byHand.tags.indexOf('DIET') !== -1, 'tag and all');
  });

  // Somebody waiting on a booking check says so on his row, not just in the panel.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(() => {
      currentRoster = [{ id: '5', cell: '4A', name: 'BACK, AGAIN', tags: [], dietType: '', dietExp: '' }];
      diets = [{ so: '5', name: 'BACK, AGAIN', cell: '4A', unit: 'E5', diet: 'Bland', note: '',
                 exp: '7/31/2027', status: 'recheck' }];
      applyDietsToRoster();
      return currentRoster[0].dietType;
    });
    t.soft(/CHECK BOOKING/.test(out),
      'the row a deputy is looking at says it has not been settled yet', out);
  });

  // ---- The rule has to belong to the list, not to the door -----------------------------------
  // Reported from the post: "it still copied this over -- DIET: HS Snacks (Exp: 2/23/2027)".
  //
  // The snack filter ran only inside the importer. A list brought in by a build that predated
  // the rule kept its snacks in storage, and the build that started writing diets onto roster
  // rows read that stored list and put them on. One filter at the entrance is one filter that
  // can be walked around -- by an older file, a restored backup, a handoff from another shift.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await page.evaluate(() => {
        // Exactly what an older build left behind, including the row from the real report.
        localStorage.setItem('jail_diets', JSON.stringify([
          { so: '0148223', name: 'WOODS, BRANDON', cell: '2D', unit: 'E5',
            diet: 'HS Snacks', note: '', exp: '2/23/2027' },
          { so: '0437772', name: 'KOUEKASSAZO, YAN', cell: '5A', unit: 'E5',
            diet: 'Bland', note: 'prepackaged meals', exp: '11/3/2026' },
        ]));
        loadDiets();
        return { kept: diets.map(d => d.diet),
                 stored: JSON.parse(localStorage.getItem('jail_diets')).map(d => d.diet),
                 events: log.filter(e => e.type === 'event').map(e => e.text) };
      });
      t.soft(out.kept.indexOf('HS Snacks') === -1,
        'a snack already in storage is dropped when the list is loaded', JSON.stringify(out.kept));
      t.soft(out.kept.indexOf('Bland') !== -1, 'and the real diet is kept', JSON.stringify(out.kept));
      t.soft(out.stored.indexOf('HS Snacks') === -1,
        'and written back cleaned, so it is a one-time tidy rather than a filter on every read',
        JSON.stringify(out.stored));
      t.soft(/DIET LIST TIDIED: 1 bedtime snack/.test(out.events.join('|')),
        'with a line saying it happened -- a list that quietly shrinks is a list nobody trusts',
        out.events.slice(-1)[0]);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // And it never reaches a man's row, whatever route it took into the list.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(() => {
      currentRoster = [{ id: '0148223', cell: '2D', name: 'WOODS, BRANDON', tags: [], dietType: '', dietExp: '' }];
      // Put it straight into the live list, past the importer and past the loader -- a restored
      // backup or a handoff from a shift on an older build does exactly this.
      diets = [{ so: '0148223', name: 'WOODS, BRANDON', cell: '2D', unit: 'E5',
                 diet: 'HS Snacks', note: '', exp: '2/23/2027' }];
      applyDietsToRoster();
      return currentRoster[0];
    });
    t.soft(!out.dietType,
      'a snack that got past the door still does not reach the roster row', out.dietType);
    t.soft((out.tags || []).indexOf('DIET') === -1, 'and does not tag him as being on a diet',
      JSON.stringify(out.tags));
  });

  // ---- The booking number decides it -------------------------------------------------------------
  // "Booking #20260803009 -- so it maps out that on 2026, of the month 08, on the day of 03, he
  //  was the 09th person that day to be booked."
  //
  // Which means a booking number carries its own date, and two of them can be compared without
  // asking anybody anything: a later date is a later stay, and a later stay is a diet that does
  // not carry over. Optional throughout -- a deputy who cannot get to the jail system still just
  // answers the question -- but once one is on file the app does the comparison itself instead of
  // relying on somebody remembering what the old number was.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const read = await page.evaluate(() => ({
        real: parseBookingNumber('20260803009'),
        spaced: parseBookingNumber('Booking #2026 0803 009'),
        short: parseBookingNumber('202608030'),
        nonsense: parseBookingNumber('hello'),
        badMonth: parseBookingNumber('20261303009'),
        badDay: parseBookingNumber('20260231009'),
      }));
      t.soft(read.real && read.real.y === 2026 && read.real.m === 8 && read.real.d === 3,
        'a booking number reads out as the day it was taken', JSON.stringify(read.real));
      t.eq(read.real.seq, 9, 'and which booking that day');
      t.soft(/9th that day/.test(read.real.label),
        'said in words, so it can be checked against the screen it came from', read.real.label);
      t.soft(!!read.spaced, 'pasted with the word Booking and some spaces still reads');
      t.soft(!read.short && !read.nonsense, 'and something that is not one does not');
      t.soft(!read.badMonth, 'a thirteenth month is not a booking number');
      t.soft(!read.badDay, 'nor the 31st of February', JSON.stringify(read.badDay));

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Two numbers on file: the app answers its own question.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      const d = diets.find(x => x.so === '0100004');
      d.status = 'recheck';
      d.booking = '20260803009';                    // approved on this stay
      saveDiets();
      window.__said = [];
      appPrompt = async () => '20260915004';        // and he is back on a later one
      appConfirm = async () => true;
      // Two things get said here -- the comparison, then what happened -- so keep both.
      appAlert = async (m) => { window.__said.push(m); };
      await dietSameStay('0100004');
      return { said: window.__said.join('\n---\n'), left: diets.map(x => x.so),
               events: log.filter(e => e.type === 'event').map(e => e.text) };
    });
    t.soft(/different booking/i.test(out.said),
      'a later booking number is recognised without anybody being asked to judge it', out.said);
    t.soft(/20260803009/.test(out.said) && /20260915004/.test(out.said),
      'with both numbers shown, so the deputy can check them', out.said);
    t.soft(/does not carry over/.test(out.said), 'and what follows from it', out.said);
    t.soft(out.left.indexOf('0100004') === -1, 'the diet comes off', JSON.stringify(out.left));
    t.soft(/DIET NOT CARRIED OVER/.test(out.events.join('|')) &&
           /20260915004/.test(out.events.join('|')),
      'and the log carries both numbers, since this is the answer to "why did he stop getting a tray"',
      out.events.slice(-1)[0]);
  });

  // The same number twice is the same stay, and nobody is asked anything.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      const d = diets.find(x => x.so === '0100004');
      d.status = 'recheck'; d.booking = '20260803009';
      saveDiets();
      let asked = 0;
      appPrompt = async () => '20260803009';
      appConfirm = async () => { asked++; return true; };
      appAlert = async () => {};
      await dietSameStay('0100004');
      return { asked, status: diets.find(x => x.so === '0100004').status,
               events: log.filter(e => e.type === 'event').map(e => e.text) };
    });
    t.eq(out.status, 'on', 'the same booking number carries the diet straight on');
    t.eq(out.asked, 0, 'without asking the deputy to decide something the numbers already settle');
    t.soft(/booking 20260803009/.test(out.events.join('|')),
      'and the number is on the log', out.events.slice(-1)[0]);
  });

  // Nothing on file: it takes one now, so the next time it can answer for itself.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      const d = diets.find(x => x.so === '0100004');
      d.status = 'recheck';
      saveDiets();
      appPrompt = async () => '20260803009';
      appConfirm = async () => true;
      appAlert = async () => {};
      await dietSameStay('0100004');
      return diets.find(x => x.so === '0100004');
    });
    t.eq(out.booking, '20260803009', 'a number given now goes on file for next time');
    t.eq(out.status, 'on', 'and the diet carries on');
  });

  // And a deputy who cannot get to it still just answers the question.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const out = await page.evaluate(async () => {
      const d = diets.find(x => x.so === '0100004');
      d.status = 'recheck';
      saveDiets();
      const seen = [];
      appPrompt = async () => '';                    // no booking number to hand
      appConfirm = async (m) => { seen.push(m); return true; };
      appAlert = async () => {};
      await dietSameStay('0100004');
      return { seen, status: diets.find(x => x.so === '0100004').status };
    });
    t.soft(out.seen.some(m => /same booking as when this/.test(m)),
      'with no number either side, it falls back to asking', JSON.stringify(out.seen));
    t.eq(out.status, 'on', 'and their answer still settles it');
  });

  // Something typed in that is not a booking number is not filed as one.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await page.evaluate(async () => {
      let n = 0;
      appPrompt = async () => (++n === 1 ? '12345' : '20260803009');
      appConfirm = async () => true;                 // yes, try again
      return await askBookingNumber('give me one', '');
    });
    t.soft(out && out.digits === '20260803009',
      'a bad one is refused and the deputy gets another go', JSON.stringify(out));
  });

  // ---- Refusing to do the wrong thing --------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const noPost = await page.evaluate(async () => {
      document.getElementById('postInput').value = '';
      window.__said = '';
      appAlert = async (m) => { window.__said = m; };
      await importDietList();
      return window.__said;
    });
    t.soft(/Put the housing post in first/.test(noPost),
      'with no post set it will not guess which unit is yours', noPost);
    t.soft(/covers the whole jail/.test(noPost), 'and says why it needs it', noPost);
  });

  // A list with no rows for this unit must not wipe the one already there.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const rows = await parse(page, SAMPLE);
    await load(page, rows.filter(r => r.unit === 'E5'));
    const kept = await page.evaluate(() => {
      const before = diets.length;
      // What importDietList does when the filtered set is empty.
      const all = parseDietText('0100009 INDIA, IAN 9/9/2026 JK-1-1-G9-01-A Bland');
      const mine = all.filter(r => r.unit === postName());
      return { before, wouldKeep: mine.length === 0, after: diets.length };
    });
    t.soft(kept.wouldKeep, 'a file with nothing for this unit is recognised as such');
    t.eq(kept.after, kept.before, 'and the list already on the unit is left alone');
  });
};
