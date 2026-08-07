'use strict';
// "Viapath/GTL handle the inmate phones and visit stations, so we have to contact our
//  connection at Viapath to ask for either of those items to get repaired. Would a button to
//  click to start the process, then the user picks what cell the issue is and if it's the
//  phone or the video visit screen that's having the issues?"
//
// The button is the easy half. The half that matters is what happens after it: the repair is
// out of the jail's hands, so nothing on this post can close it, and it stays broken across
// shifts. A dead phone is the kind of thing that gets mentioned once in a logbook and then
// discovered again three days later by the next deputy, at the door, by a man who wants to
// ring home.
//
// So this is its own track, and deliberately not the two that look like it:
//   Archibus is county maintenance -- a work order, and often a cell off the count.
//   Slating is told when a cell closes.
// Neither applies. Nobody at the jail is being told, no work order exists, and the cell stays
// exactly as open as it was.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// Drives the flow the way the modal presents it: cell, then which item, then the fault.
// `answers` are fed to the prompts in order; `email` decides whether the Viapath email is
// accepted or turned down.
// `together` answers the "put the others on the same email?" question; it defaults to no so
// the older checks below still describe one fault going out on its own.
const report = (page, { where, item, fault, email = false, extraConfirm = true, together = false }) =>
  page.evaluate(async (a) => {
    window.__mailto = null;
    window.__said = [];
    const origCreate = document.createElement.bind(document);
    document.createElement = (tag) => {
      const el = origCreate(tag);
      if (tag === 'a') el.click = () => { window.__mailto = el.href; };
      return el;
    };
    const prompts = [a.where, a.fault];
    let p = 0;
    appPrompt = async () => (p < prompts.length ? prompts[p++] : null);
    appSelect = async () => a.item;
    appConfirm = async (m) => {
      if (/Open an email to Viapath/.test(m)) return a.email;
      if (/in the same email/.test(m)) return a.together;
      return a.extraConfirm;
    };
    appAlert = async (m) => { window.__said.push(m); };
    await handleViapathClick();
    document.createElement = origCreate;
    return {
      mailto: window.__mailto,
      said: window.__said,
      open: viapathIssues.map((v) => ({ cell: v.cell, place: v.place, item: v.item, fault: v.fault, ticket: v.ticket })),
      events: log.filter((e) => e.type === 'event').map((e) => e.text),
    };
  }, { where, item, fault, email, extraConfirm, together });

const partsOf = (mailto) => ({
  subject: decodeURIComponent(((mailto || '').match(/subject=([^&]*)/) || [])[1] || ''),
  body: decodeURIComponent(((mailto || '').match(/body=([^&]*)/) || [])[1] || ''),
});

const panel = (page) => page.evaluate(() => ({
  count: document.getElementById('viapathCount').textContent,
  rows: document.querySelectorAll('#viapathList .item-row').length,
  text: document.getElementById('viapathList').textContent.replace(/\s+/g, ' ').trim(),
}));

exports.name = 'phones and video screens, which are Viapath\'s to fix and nobody else\'s';

exports.run = async (base, t) => {
  // ---- Reporting one --------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'E5'; });
    const out = await report(page, { where: '4b', item: 'PHONE', fault: 'no dial tone', email: true });

    t.eq(out.open.length, 1, 'the report goes on a list of its own');
    t.eq(out.open[0].cell, '4B', 'under the cell, normalised the way every other cell is');
    t.eq(out.open[0].item, 'PHONE', 'and the item that was picked');
    t.soft(/VIAPATH REPAIR REQUESTED: Cell 4B inmate phone -- no dial tone/.test(out.events.join('|')),
      'the log says what is broken and what is wrong with it', out.events.slice(-1)[0]);

    // The email. Main contact addressed, secondary copied -- both were given for a reason.
    t.soft(/^mailto:richard\.clark@viapath\.com\?/.test(out.mailto || ''),
      'the main contact is the one it is addressed to', out.mailto);
    t.soft(/cc=richard\.day%40viapath\.com/.test(out.mailto || ''),
      'and the secondary contact is copied in', out.mailto);
    const body = decodeURIComponent(((out.mailto || '').match(/body=([^&]*)/) || [])[1] || '');
    const subject = decodeURIComponent(((out.mailto || '').match(/subject=([^&]*)/) || [])[1] || '');
    t.soft(/E5 Cell 4B inmate phone out of service/.test(subject),
      'the subject says the unit, the place and the thing', subject);
    // Viapath are not in the building. A subject line alone -- which is all the Slating emails
    // carry -- tells somebody outside nothing they can act on.
    t.soft(/Cell 4B/.test(body) && /Inmate phone/.test(body) && /no dial tone/.test(body),
      'and the body carries what an outside vendor needs to act on it', body);
    t.soft(/Franklin County/.test(body), 'saying which agency it is from', body);
    t.soft(/Reported:/.test(body), 'and when it was reported', body);
    t.soft(/EMAIL TO VIAPATH STARTED/.test(out.events.join('|')), 'and the log records it going');

    // Nothing has happened to the cell. This is the whole point of it being its own track.
    const untouched = await page.evaluate(() => ({
      cells: offlineCells.length,
      archibus: log.filter((e) => /ARCHIBUS/.test(e.text || '')).length,
      slating: log.filter((e) => /SLATING/.test(e.text || '')).length,
    }));
    t.eq(untouched.cells, 0, 'the cell does not come off the count -- a dead phone is not a closed cell');
    t.eq(untouched.archibus, 0, 'no Archibus work order is raised, because this is not county maintenance');
    t.eq(untouched.slating, 0, 'and Slating are not told, because nothing about the cell has changed');

    const p = await panel(page);
    t.eq(p.rows, 1, 'one row on the panel');
    t.soft(/1 OUT/.test(p.count), 'the header counts what is out', p.count);
    t.soft(/Cell 4B inmate phone/.test(p.text) && /no dial tone/.test(p.text),
      'and the row says which and what', p.text);
    t.soft(/out 0m/.test(p.text), 'with how long it has been out', p.text);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Not everything is in a cell ---------------------------------------------------------
  // The dayroom phone and the professional visitation room are real places something breaks,
  // and neither of them has a cell number. Refusing anything that isn't a cell would push the
  // deputy back to the logbook for exactly the faults nobody else can guess at.
  await withApp(base, { init: seeded() }, async (page) => {
    const out = await report(page, { where: 'dayroom', item: 'VIDEO', fault: 'screen stays black' });
    t.eq(out.open[0].cell, '', 'somewhere that is not a cell is not forced into being one');
    t.eq(out.open[0].place, 'DAYROOM', 'it is kept as the place it is');
    t.soft(/VIAPATH REPAIR REQUESTED: DAYROOM video visit screen/.test(out.events.join('|')),
      'and reads as a place in the log rather than a cell', out.events.slice(-1)[0]);
    // Turned the email down: the report still stands, and the app says so rather than
    // leaving the deputy thinking Viapath have been told.
    t.soft(/Nothing has been sent yet/.test(out.said.join('|')),
      'declining the email says plainly that nobody has been told yet', out.said.join('|'));
  });

  // ---- The same phone, reported again ------------------------------------------------------
  // Three shifts each filing the same dead phone is how a vendor learns to skim our email.
  await withApp(base, { init: seeded() }, async (page) => {
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone', email: true });
    const again = await report(page, { where: '4b', item: 'PHONE', fault: 'still dead', email: true });
    t.eq(again.open.length, 1, 'the same phone reported twice is still one broken phone');
    t.soft(/VIAPATH FOLLOW-UP SENT/.test(again.events.join('|')),
      'and the second report becomes a follow-up on the first', again.events.slice(-1)[0]);
    t.soft(/out 0m/.test(again.events.join('|')),
      'which says how long it has been out, because that is the argument', again.events.slice(-1)[0]);

    // A different item in the same cell is a different fault, though.
    const other = await report(page, { where: '4B', item: 'VIDEO', fault: 'no picture' });
    t.eq(other.open.length, 2, 'the video screen in that cell is its own problem');
  });

  // ---- A ticket number comes back ----------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone' });
    const out = await page.evaluate(async () => {
      appPrompt = async () => 'VP-77120';
      const id = viapathIssues[0].id;
      await viapathTicket(id);
      return {
        ticket: viapathIssues[0].ticket,
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
        panel: document.getElementById('viapathList').textContent.replace(/\s+/g, ' '),
        stored: JSON.parse(localStorage.getItem('jail_viapath') || '[]')[0].ticket,
      };
    });
    t.eq(out.ticket, 'VP-77120', 'their ticket number goes on the row');
    t.eq(out.stored, 'VP-77120', 'and is written down, not just displayed');
    t.soft(/VIAPATH TICKET # RECORDED/.test(out.events.join('|')), 'with the log saying so');
    t.soft(/ticket VP-77120/.test(out.panel), 'the panel shows it -- it is the only handle on the job', out.panel);

    // And it rides the follow-up, so nobody has to go and find the original email.
    const chased = await page.evaluate(async () => {
      window.__mailto = null;
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'a') el.click = () => { window.__mailto = el.href; };
        return el;
      };
      appConfirm = async () => true;
      await viapathChase(viapathIssues[0].id);
      document.createElement = origCreate;
      return window.__mailto;
    });
    const body = decodeURIComponent(((chased || '').match(/body=([^&]*)/) || [])[1] || '');
    const subject = decodeURIComponent(((chased || '').match(/subject=([^&]*)/) || [])[1] || '');
    t.soft(/^Follow-up:/.test(subject), 'a chase says it is a chase in the subject', subject);
    t.soft(/VP-77120/.test(body), 'and quotes their own ticket number back at them', body);
    t.soft(/Following up/.test(body), 'and reads as a follow-up rather than a fresh report', body);
  });

  // ---- Fixed ---------------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone' });

    // Asked first: the row coming off is the app forgetting a thing nobody else is tracking.
    const refused = await page.evaluate(async () => {
      appConfirm = async () => false;
      await viapathFixed(viapathIssues[0].id);
      return viapathIssues.length;
    });
    t.eq(refused, 1, 'it asks before forgetting a repair nothing else is keeping track of');

    const done = await page.evaluate(async () => {
      appConfirm = async () => true;
      await viapathFixed(viapathIssues[0].id);
      return {
        left: viapathIssues.length,
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
        count: document.getElementById('viapathCount').textContent,
        text: document.getElementById('viapathList').textContent,
      };
    });
    t.eq(done.left, 0, 'and then it comes off the list');
    t.soft(/VIAPATH REPAIR CLEARED: Cell 4B inmate phone back in service -- was out/.test(done.events.join('|')),
      'the log records it working again, and how long it was not', done.events.slice(-1)[0]);
    t.soft(/ALL WORKING/.test(done.count), 'the header goes quiet', done.count);
    t.soft(/No phones or video screens reported out/.test(done.text), 'and so does the panel', done.text);
  });

  // ---- It survives the shift it was reported on ---------------------------------------------
  // This is the reason the feature exists. A phone out on nights is still out on days, and the
  // deputy coming on should hear it from the app instead of from the man at the door.
  await withApp(base, { init: seeded() }, async (page) => {
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone' });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof renderViapath === 'function');
    const p = await panel(page);
    t.eq(p.rows, 1, 'still there after the app is closed and reopened');
    t.soft(/Cell 4B inmate phone/.test(p.text), 'with the fault intact', p.text);

    // And it is named in the pre-relief list, which is the one screen a deputy reads before
    // handing the post over.
    const said = await page.evaluate(async () => {
      let seen = '';
      appConfirm = async (m) => { seen = m; return false; };
      appAlert = async () => {};
      await saveHandoff(false);
      return seen;
    });
    t.soft(/next deputy is taking on/.test(said), 'the relief check lists what is being carried', said);
    t.soft(/Cell 4B inmate phone is out .* -- with Viapath/.test(said),
      'and a phone with Viapath is one of the things being carried', said);
    // Not in the "sort this out" half: there is nothing this post can do about it, and a list
    // that always has something on it is a list that gets clicked through.
    t.soft(!/Sort th[ie]s.*inmate phone/s.test(said.split('taking on')[0]),
      'and not listed as something to fix before leaving, because it cannot be fixed from here');
  });

  // ---- A video screen out with visits booked on it ------------------------------------------
  await withApp(base, {
    init: seeded(`localStorage.setItem('jail_universal_roster', JSON.stringify([
        { id: '1', cell: '4B', name: 'ALPHA, ANDREW', tags: [] }]));`),
  }, async (page) => {
    await page.evaluate(() => {
      visits = [{ name: 'ALPHA, ANDREW', time: '14:00', id: 1 }];
    });
    const out = await report(page, { where: '4B', item: 'VIDEO', fault: 'screen stays black', email: true });
    t.soft(/1 video visit on today's list for cell 4B/.test(out.said.join('|')),
      'a screen going down with a visit booked on it says so, while somebody can still ring',
      out.said.join('|'));
  });

  // ---- Several out at once -------------------------------------------------------------------
  // "What if we have multiple video screens or phones broken -- should they each get an email?"
  //
  // No. They are several repairs and one visit. A tech sent out for cell 4B who is not told
  // about 7A and 11C makes the trip three times, and two of those emails sit unread while men
  // wait to ring home. So: tracked apart, because they come back one at a time and each keeps
  // its own clock and its own ticket -- emailed together, because that is one journey.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'E5'; });
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone', email: true });
    await report(page, { where: '7A', item: 'PHONE', fault: 'handset cut off', email: false });

    const third = await report(page, {
      where: '11C', item: 'PHONE', fault: 'rings out', email: true, together: true });

    t.eq(third.open.length, 3, 'three dead phones are still three separate repairs');
    const { subject, body } = partsOf(third.mailto);
    t.soft(/E5 - 3 inmate phones out of service/.test(subject),
      'but one email, and the subject says how many and what they are', subject);
    // "3 items" would hide the thing a vendor most needs to notice: it is all the phones.
    t.soft(!/3 items out/.test(subject), 'named rather than counted, so the pattern is visible', subject);
    t.soft(/Cell 4B/.test(body) && /Cell 7A/.test(body) && /Cell 11C/.test(body),
      'every one of them is on it', body);
    t.soft(/no dial tone/.test(body) && /handset cut off/.test(body) && /rings out/.test(body),
      'each with its own fault -- they are not the same repair', body);
    t.soft(/1\./.test(body) && /2\./.test(body) && /3\./.test(body),
      'numbered, so a reply can point at one of them', body);
    t.soft(/out \d/.test(body), 'and how long each has been out', body);
    t.soft(/one visit/.test(body), 'and it asks for the one visit that is the whole point', body);

    // The two that were already waiting have now been chased, whatever button did it.
    t.soft(/VIAPATH FOLLOW-UP SENT: Cell 4B inmate phone, Cell 7A inmate phone -- carried on the same email/
      .test(third.events.join('|')),
      'the ones carried along are recorded as chased, by name', third.events.slice(-1)[0]);

    // Each still clears on its own. This is why they are not merged into one row.
    const afterFix = await page.evaluate(async () => {
      appConfirm = async () => true;
      await viapathFixed(viapathIssues.find((v) => v.cell === '7A').id);
      return {
        left: viapathIssues.map((v) => v.cell),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(JSON.stringify(afterFix.left) === '["4B","11C"]',
      'one coming back does not take the others off with it', JSON.stringify(afterFix.left));
    t.soft(/CLEARED: Cell 7A inmate phone/.test(afterFix.events.join('|')),
      'and only that one is logged as working again');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Saying no keeps it to the one just reported -- a fault Viapath already have a date for is
  // better left alone, and the deputy is the one who knows that.
  await withApp(base, { init: seeded() }, async (page) => {
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone', email: true });
    const alone = await report(page, {
      where: '7A', item: 'PHONE', fault: 'handset cut off', email: true, together: false });
    const { subject, body } = partsOf(alone.mailto);
    t.soft(/E5 Cell 7A inmate phone out of service/.test(subject),
      'declining keeps the email to the one just reported', subject);
    t.soft(!/4B/.test(body), 'and the other one is not on it', body);
    t.soft(!/carried on the same email/.test(alone.events.join('|')),
      'nor is it recorded as having been chased');
  });

  // A phone and a screen is a mixed bag, and the subject has to stay honest about that.
  await withApp(base, { init: seeded() }, async (page) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'E5'; });
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone' });
    const mixed = await report(page, {
      where: '9A', item: 'VIDEO', fault: 'screen stays black', email: true, together: true });
    const { subject, body } = partsOf(mixed.mailto);
    t.soft(/E5 - 2 phones and video visit screens out of service/.test(subject),
      'two different things are not called two of one thing', subject);
    t.soft(/Inmate phone/.test(body) && /Video visit screen/.test(body),
      'and the body names each kind', body);
  });

  // ---- One email at the start of a shift ------------------------------------------------------
  // Coming on to a unit with several already out, nothing new to report, and a vendor who has
  // gone quiet. This is the button that exists for that.
  await withApp(base, { init: seeded() }, async (page) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'E5'; });
    await report(page, { where: '4B', item: 'PHONE', fault: 'no dial tone' });

    const oneOnly = await page.evaluate(() =>
      document.getElementById('viapathChaseAllBtn').style.display);
    t.eq(oneOnly, 'none', 'with one fault out there is no all-of-them button -- the row has CHASE');

    await report(page, { where: '9A', item: 'VIDEO', fault: 'screen stays black' });
    t.soft(await page.evaluate(() =>
      document.getElementById('viapathChaseAllBtn').style.display === 'block'),
      'it appears as soon as there is more than one');

    const out = await page.evaluate(async () => {
      window.__mailto = null;
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'a') el.click = () => { window.__mailto = el.href; };
        return el;
      };
      appConfirm = async () => true;
      await viapathChaseAll();
      document.createElement = origCreate;
      return {
        mailto: window.__mailto,
        chases: viapathIssues.map((v) => v.chases),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    const { subject, body } = partsOf(out.mailto);
    t.soft(/^Follow-up: /.test(subject), 'it goes as a follow-up, not a fresh report', subject);
    t.soft(/Cell 4B/.test(body) && /Cell 9A/.test(body), 'covering everything still out', body);
    t.soft(JSON.stringify(out.chases) === '[1,1]', 'each row counts the chase',
      JSON.stringify(out.chases));
    t.soft(/VIAPATH FOLLOW-UP SENT: Cell 4B inmate phone, DAYROOM video visit screen|VIAPATH FOLLOW-UP SENT: Cell 4B inmate phone, Cell 9A video visit screen/
      .test(out.events.join('|')),
      'and the log names what went on it -- one email', out.events.slice(-1)[0]);
    t.soft(/-- one email/.test(out.events.join('|')),
      'saying plainly that it was one message and not several');
  });

  // ---- Backing out ----------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const nothing = await page.evaluate(async () => {
      appPrompt = async () => null;
      await handleViapathClick();
      return viapathIssues.length;
    });
    t.eq(nothing, 0, 'cancelling the first question leaves nothing behind');

    const noItem = await page.evaluate(async () => {
      appPrompt = async () => '4B';
      appSelect = async () => null;
      await handleViapathClick();
      return viapathIssues.length;
    });
    t.eq(noItem, 0, 'and so does cancelling the second');
  });
};
