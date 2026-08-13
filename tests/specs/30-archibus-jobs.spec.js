'use strict';
// "Shouldn't the app keep track of archibus entries like the phone/video?"
//
// It should, and it didn't. A work order got one line in the activity log and then vanished.
//
// That was survivable for the one case the app did handle -- a cell taken out of service, which
// the Cell Tracker carries and which comes off the count, so nobody can miss it. But most work
// orders are not a cell. A dryer, a dayroom light, a door that will not latch, a shower running
// cold. Those were logged once by whoever raised them and were then invisible to the next three
// shifts, who had no way of telling whether anything had been reported at all -- so it gets
// reported again, or worse, everyone assumes somebody else did it.
//
// Same failure as the dead phone, same answer: it stays on a list until somebody says the work
// is done. And the two records stay separate on purpose -- the cell coming back into service is
// a different fact from the work being finished, and only a person knows which has happened.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// One press of LOG AN ARCHIBUS WORK ORDER. The flow asks: number, cell, what for, and (only
// when there is no cell) whereabouts.
const raise = (page, { wo, cell = '', what, place = '', confirm = false }) =>
  page.evaluate(async (a) => {
    const answers = [a.wo, a.cell, a.what];
    if (!a.cell) answers.push(a.place);
    let p = 0;
    window.__said = [];
    window.__opened = '';
    window.open = (url) => { window.__opened = url; return null; };
    appPrompt = async () => (p < answers.length ? answers[p++] : null);
    appConfirm = async () => a.confirm;
    appAlert = async (m) => { window.__said.push(m); };
    await handleArchibusClick();
    return {
      said: window.__said,
      opened: window.__opened,
      jobs: archibusJobs.map((j) => ({ wo: j.wo, what: j.what, cell: j.cell, place: j.place })),
      events: log.filter((e) => e.type === 'event').map((e) => e.text),
    };
  }, { wo, cell, what, place, confirm });

const panel = (page) => page.evaluate(() => {
  renderArchibus();
  return {
    count: document.getElementById('archibusCount').textContent,
    rows: document.querySelectorAll('#archibusList .item-row').length,
    text: document.getElementById('archibusList').textContent.replace(/\s+/g, ' ').trim(),
  };
});

exports.name = 'archibus work orders stay on a list, like the phones do';

exports.run = async (base, t) => {
  // ---- A work order that is not about a cell ------------------------------------------------
  // The case that used to disappear entirely.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const out = await raise(page, { wo: 'wo-40912', what: 'dryer not heating', place: 'laundry' });

    t.soft(/archibus\.co\.franklin\.oh\.us/.test(out.opened),
      'the county Archibus site opens before the work order is recorded', out.opened);
    t.eq(out.jobs.length, 1, 'a work order with no cell still goes on a list');
    t.eq(out.jobs[0].wo, 'WO-40912', 'with the number, as typed but tidied');
    t.eq(out.jobs[0].what, 'dryer not heating', 'and what it is actually for');
    t.eq(out.jobs[0].place, 'LAUNDRY', 'and whereabouts, since there is no cell to name it by');
    t.soft(/ARCHIBUS WORK ORDER SUBMITTED \(WO-40912\).*dryer not heating/.test(out.events.join('|')),
      'the log says what it is for, not just a number nobody can look up',
      out.events.slice(-1)[0]);

    const p = await panel(page);
    t.eq(p.rows, 1, 'one row on the panel');
    t.soft(/1 OPEN/.test(p.count), 'counted in the header', p.count);
    t.soft(/LAUNDRY -- dryer not heating/.test(p.text),
      'named by where it is and what is wrong, which is how it gets asked about', p.text);
    t.soft(/WO-40912/.test(p.text) && /open \d/.test(p.text),
      'with its number and how long it has been open', p.text);

    // Nothing about the unit has changed: no cell off the count, nobody emailed.
    const untouched = await page.evaluate(() => ({
      cells: offlineCells.length,
      slating: log.filter((e) => /SLATING/.test(e.text || '')).length,
    }));
    t.eq(untouched.cells, 0, 'a broken dryer does not take a cell off the count');
    t.eq(untouched.slating, 0, 'and Slating are not told, because no cell has closed');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- It survives the shift ------------------------------------------------------------------
  // The whole point. Three shifts later somebody still knows the dryer was reported.
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-1', what: 'dryer not heating', place: 'laundry' });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderArchibus === 'function');
    const p = await panel(page);
    t.eq(p.rows, 1, 'still there after the app is closed and reopened');
    t.soft(/dryer not heating/.test(p.text), 'with what it was for intact', p.text);

    // And it is named in the pre-relief list, which is the screen read before handing over.
    const said = await page.evaluate(async () => {
      let seen = '';
      appConfirm = async (m) => { seen = m; return false; };
      appAlert = async () => {};
      await saveHandoff(false);
      return seen;
    });
    t.soft(/next deputy is taking on/.test(said), 'the relief check lists what is carried', said);
    t.soft(/LAUNDRY -- dryer not heating -- Archibus WO-1, open \d/.test(said),
      'and an open work order is one of the things being carried', said);
  });

  // ---- Notes, because "did anyone chase it" is the next question ------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-1', what: 'dayroom light out', place: 'dayroom' });
    const out = await page.evaluate(async () => {
      appPrompt = async () => 'maintenance looked at it Tuesday, parts on order';
      await archibusNote(archibusJobs[0].id);
      renderArchibus();
      return {
        text: document.getElementById('archibusList').textContent.replace(/\s+/g, ' ').trim(),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(/parts on order/.test(out.text), 'a note shows on the row', out.text);
    t.soft(/ARCHIBUS WORK ORDER UPDATE \(WO-1\).*parts on order/.test(out.events.join('|')),
      'and goes on the log against its number', out.events.slice(-1)[0]);
  });

  // ---- Done ------------------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-1', what: 'dryer not heating', place: 'laundry' });
    await raise(page, { wo: 'WO-2', what: 'shower runs cold', place: 'showers' });
    const out = await page.evaluate(async () => {
      appConfirm = async () => true;
      await archibusDone(archibusJobs[0].id);
      return {
        left: archibusJobs.map((j) => j.wo),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(JSON.stringify(out.left) === '["WO-2"]',
      'one being finished does not take the others off with it', JSON.stringify(out.left));
    t.soft(/ARCHIBUS WORK ORDER COMPLETED \(WO-1\).*was open \d/.test(out.events.join('|')),
      'and the log records it done, and how long it took', out.events.slice(-1)[0]);
  });

  // Saying no leaves it exactly where it was.
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-1', what: 'dryer not heating', place: 'laundry' });
    const left = await page.evaluate(async () => {
      appConfirm = async () => false;
      await archibusDone(archibusJobs[0].id);
      return archibusJobs.length;
    });
    t.eq(left, 1, 'answering "not yet" leaves it open');
  });

  // ---- The same number twice --------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-40912', what: 'dryer not heating', place: 'laundry' });
    const again = await raise(page, { wo: 'wo-40912', what: 'dryer again', place: 'laundry' });
    t.eq(again.jobs.length, 1, 'the same work order number does not go on twice');
    t.soft(/already on the list/.test(again.said.join('|')),
      'the deputy is told it is already there', again.said.join('|'));
    t.soft(/open \d/.test(again.said.join('|')), 'and how long it has been open',
      again.said.join('|'));
    t.soft(/NOTE/.test(again.said.join('|')), 'and pointed at the way to add to it',
      again.said.join('|'));
  });

  // ---- A cell work order is on both records, on purpose ---------------------------------------
  // The Cell Tracker says the cell is out of service. This list says the work order is open.
  // They are different facts, and finishing the work does not by itself reopen the cell -- only
  // somebody who has looked at it knows that, so it is asked rather than assumed.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const out = await raise(page, { wo: 'WO-77', cell: '4b', what: 'door will not latch',
                                    confirm: true });
    t.eq(out.jobs.length, 1, 'a cell work order goes on the list as well');
    t.eq(out.jobs[0].cell, '4B', 'under the cell, normalised like every other cell');

    const both = await page.evaluate(() => ({
      cellDown: offlineCells.filter((c) => c.cell === '4B' && c.status === 'MAINTENANCE').length,
      archibusOnCell: (offlineCells.find((c) => c.cell === '4B') || {}).archibus,
    }));
    t.eq(both.cellDown, 1, 'and the cell still comes off the count, as it did before');
    t.eq(both.archibusOnCell, 'WO-77', 'with the number against it in the Cell Tracker');

    // Finishing the work offers to put the cell back, and does not do it silently.
    const after = await page.evaluate(async () => {
      const asked = [];
      appConfirm = async (m) => { asked.push(m); return true; };
      appAlert = async () => {};
      await archibusDone(archibusJobs[0].id);
      return { asked, jobs: archibusJobs.length, cell: offlineCells.find((c) => c.cell === '4B') };
    });
    t.soft(/still down for maintenance in the Cell Tracker/.test(after.asked.join('|')),
      'finishing the work asks about the cell rather than assuming', after.asked.join('|'));
    t.eq(after.jobs, 0, 'the work order comes off');
    t.soft(!after.cell || !['MAINTENANCE', 'DEEPCLEAN'].includes(after.cell.status),
      'and saying yes puts the cell back in service',
      JSON.stringify(after.cell));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Saying no keeps the cell down: the work order is finished, the cell is not ready.
  await withApp(base, { init: seeded() }, async (page) => {
    await raise(page, { wo: 'WO-77', cell: '4B', what: 'door will not latch', confirm: true });
    const after = await page.evaluate(async () => {
      let n = 0;
      appConfirm = async () => (++n === 1);      // yes to done, no to reopening the cell
      appAlert = async () => {};
      await archibusDone(archibusJobs[0].id);
      return { jobs: archibusJobs.length, cell: offlineCells.find((c) => c.cell === '4B') };
    });
    t.eq(after.jobs, 0, 'the work order is finished');
    t.soft(after.cell && after.cell.status === 'MAINTENANCE',
      'but a cell nobody has checked stays down -- two records, two decisions',
      JSON.stringify(after.cell));
  });

  // ---- Backing out ------------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const none = await page.evaluate(async () => {
      appPrompt = async () => null;
      appConfirm = async () => false;
      appAlert = async () => {};
      await handleArchibusClick();
      return { jobs: archibusJobs.length, events: log.filter((e) => /ARCHIBUS/.test(e.text || '')).length };
    });
    t.eq(none.jobs, 0, 'cancelling the number leaves nothing behind');
    t.eq(none.events, 0, 'and writes nothing to the log');
  });
};
