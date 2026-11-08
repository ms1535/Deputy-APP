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
// One press of the button. `faults` is what gets typed in before answering "no" to "anything
// else out?" -- one entry is the ordinary case, several is the batch. `together` answers the
// question about items that were already waiting from before; it defaults to no so the older
// checks below still describe one fault going out on its own.
const press = (page, { faults, email = false, extraConfirm = true, together = false }) =>
  page.evaluate(async (a) => {
    window.__mailto = null;
    window.__said = [];
    const origCreate = document.createElement.bind(document);
    document.createElement = (tag) => {
      const el = origCreate(tag);
      if (tag === 'a') el.click = () => { window.__mailto = el.href; };
      return el;
    };
    // The flow asks where, then what is wrong, once per item.
    const prompts = [];
    // A video screen that is not in a cell also asks which pod (so its visits can be flagged).
    a.faults.forEach((f) => {
      if (f.item === 'VIDEO' && !/\d/.test(f.where)) prompts.push(f.where, f.pod || '', f.fault);
      else prompts.push(f.where, f.fault);
    });
    let p = 0, picked = 0;
    appPrompt = async () => (p < prompts.length ? prompts[p++] : null);
    appSelect = async () => a.faults[Math.min(picked++, a.faults.length - 1)].item;
    // Matched on the modal title, not the wording: the wording is what gets rewritten when
    // somebody at a desk says a question reads wrong, and a stub keyed to it turns that into a
    // spec that hangs rather than one that fails.
    appConfirm = async (m, title) => {
      if (title === 'Email Viapath') return a.email;
      if (title === 'One Email or Several') return a.together;
      // Keep going until everything in the list has been typed in, then stop.
      if (title === 'Anything Else Out?') return p < prompts.length;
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
  }, { faults, email, extraConfirm, together });

// The single-fault case, which is most of this spec.
const report = (page, { where, item, fault, ...rest }) =>
  press(page, Object.assign({ faults: [{ where, item, fault }] }, rest));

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
    // Reported today, so no date line: the email carries its own timestamp and a second one in
    // the body is clutter. And never the app's own "out 3d 4h" row tag, which is written for a
    // deputy glancing at a panel and means nothing to a vendor.
    t.soft(!/Reported:/.test(body),
      'nothing reported today gets a timestamp -- the email is already dated', body);
    t.soft(!/\bout \d+[dhm]/.test(body),
      'and the app\'s how-long-it-has-been-out tag stays in the app', body);
    t.soft(!/\d{1,2}:\d{2}/.test(body), 'no time of day anywhere in it', body);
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
    // Now caught by reviewVisitsAgainstScreens (spec 87): the pod's visits are raised for
    // cancelling rather than a one-line "somebody needs telling". Answering no leaves it listed.
    const out = await report(page, { where: '4B', item: 'VIDEO', fault: 'screen stays black', email: true, extraConfirm: false });
    t.soft(/VIDEO VISITS NEED CANCELLING, SCREEN DOWN: ALPHA, ANDREW/.test(out.events.join('|')),
      'a screen going down with a visit booked on it raises that visit for cancelling, while somebody can still ring',
      out.events.join('|'));
  });

  // ---- Several out at once, in one sitting ----------------------------------------------------
  // "Not sure how you get multiples put in."
  //
  // You couldn't, really. The button took one fault and stopped, so three dead phones meant
  // pressing it three times and only being asked about grouping them at the end of the third.
  // It now keeps asking until told there is nothing else, and what gets typed in one sitting
  // goes out on one email.
  //
  // They are several repairs and one visit: tracked apart, because they come back one at a
  // time -- emailed together, because a tech sent out for cell 4B who is not told about 7A and
  // 11C makes the trip three times.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    await page.evaluate(() => { document.getElementById('postInput').value = 'E5'; });
    const third = await press(page, {
      email: true,
      faults: [
        { where: '4B', item: 'PHONE', fault: 'no dial tone' },
        { where: '7A', item: 'PHONE', fault: 'handset cut off' },
        { where: '11C', item: 'PHONE', fault: 'rings out' },
      ],
    });

    t.eq(third.open.length, 3, 'three dead phones go in on one press of the button');
    t.eq(third.events.filter((e) => /VIAPATH REPAIR REQUESTED/.test(e)).length, 3,
      'and the log gets a line each, because it is read a row at a time');
    t.eq((third.mailto || '').length > 0, true, 'one email, not three');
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
    t.soft(!/\bout \d+[dhm]/.test(body),
      'and none of them carries the app\'s out-for tag', body);
    t.soft(/one visit/.test(body), 'and it asks for the one visit that is the whole point', body);

    // All three were reported together, so none of them is a follow-up on anything.
    t.soft(!/FOLLOW-UP/.test(third.events.join('|')),
      'nothing typed in this sitting is recorded as a chase -- it is all new', third.events.join('|'));

    // ---- The ticket that comes back ----------------------------------------------------------
    // "When I spaced them out it put them all under one fix it ticket." Viapath answer an
    // email, not an item, so one number usually comes back for the lot. Typing it onto three
    // rows by hand is how two of them end up without one.
    const ticketed = await page.evaluate(async () => {
      appPrompt = async () => 'VP-77120';
      appConfirm = async (m) => { window.__askedAbout = m; return true; };
      await viapathTicket(viapathIssues[0].id);
      return {
        asked: window.__askedAbout,
        tickets: viapathIssues.map((v) => v.ticket),
        events: log.filter((e) => e.type === 'event').map((e) => e.text),
      };
    });
    t.soft(/went to Viapath on the same email as/.test(ticketed.asked || ''),
      'putting a ticket on one row asks whether it covers the others it was emailed with',
      ticketed.asked);
    t.soft(/Say no if Viapath gave each one its own number/.test(ticketed.asked || ''),
      'and says plainly when the answer is no', ticketed.asked);
    t.soft(JSON.stringify(ticketed.tickets) === '["VP-77120","VP-77120","VP-77120"]',
      'one ticket lands on all three without being typed three times',
      JSON.stringify(ticketed.tickets));
    t.soft(/one ticket covering all of them/.test(ticketed.events.join('|')),
      'and the log says it is one ticket rather than three', ticketed.events.slice(-1)[0]);

    // Each still clears on its own. A shared ticket number is not a shared repair -- this is
    // the exact thing that must not follow from putting them on one email.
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

  // A row Viapath gave its own number to keeps it -- the offer is only ever to fill blanks.
  await withApp(base, { init: seeded() }, async (page) => {
    await press(page, {
      email: true,
      faults: [
        { where: '4B', item: 'PHONE', fault: 'no dial tone' },
        { where: '7A', item: 'PHONE', fault: 'handset cut off' },
      ],
    });
    const out = await page.evaluate(async () => {
      appConfirm = async () => true;
      appPrompt = async () => 'VP-90001';
      await viapathTicket(viapathIssues[1].id);      // 7A gets its own number first
      window.__asked = null;
      appConfirm = async (m) => { window.__asked = m; return true; };
      appPrompt = async () => 'VP-90002';
      await viapathTicket(viapathIssues[0].id);      // then 4B gets a different one
      return { asked: window.__asked, tickets: viapathIssues.map((v) => v.ticket) };
    });
    t.soft(out.asked === null, 'a row that already has its own ticket is never asked about');
    t.soft(JSON.stringify(out.tickets) === '["VP-90002","VP-90001"]',
      'and is not overwritten by the next one typed in', JSON.stringify(out.tickets));
  });

  // Saying no when Viapath gave each one its own number.
  await withApp(base, { init: seeded() }, async (page) => {
    await press(page, {
      email: true,
      faults: [
        { where: '4B', item: 'PHONE', fault: 'no dial tone' },
        { where: '7A', item: 'PHONE', fault: 'handset cut off' },
      ],
    });
    const tickets = await page.evaluate(async () => {
      appPrompt = async () => 'VP-77120';
      appConfirm = async () => false;
      await viapathTicket(viapathIssues[0].id);
      return viapathIssues.map((v) => v.ticket);
    });
    t.soft(JSON.stringify(tickets) === '["VP-77120",""]',
      'saying no leaves the other one blank, ready for its own number', JSON.stringify(tickets));
  });

  // Backing out of the very first item, then saying there is nothing else, must not leave a
  // half-made entry or send an email about nothing.
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      window.__mailto = null;
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'a') el.click = () => { window.__mailto = el.href; };
        return el;
      };
      appPrompt = async () => null;                 // cancels at "which cell"
      appConfirm = async () => false;               // and says no to trying again
      appAlert = async () => {};
      await handleViapathClick();
      document.createElement = origCreate;
      return { mailto: window.__mailto, open: viapathIssues.length,
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });
    t.eq(out.open, 0, 'backing out of the first item adds nothing to the list');
    t.soft(out.mailto === null, 'and sends no email about nothing');
    t.soft(!/VIAPATH/.test(out.events.join('|')), 'and writes nothing to the log');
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

  // ---- Something out since before today --------------------------------------------------------
  // A date earns its place here, because a follow-up is entirely about how long it has sat.
  // Still a plain date: no time of day, and not the app's row tag.
  await withApp(base, { init: seeded() }, async (page) => {
    const out = await page.evaluate(async () => {
      const then = new Date(Date.now() - 3 * 86400000);
      viapathIssues = [{ id: 1, cell: '4B', place: '', item: 'PHONE', fault: 'no dial tone',
                         atMs: then.getTime(), ticket: 'VP-77120' }];
      saveViapath();
      window.__mailto = null;
      const origCreate = document.createElement.bind(document);
      document.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'a') el.click = () => { window.__mailto = el.href; };
        return el;
      };
      appConfirm = async () => true;
      await viapathChase(1);
      document.createElement = origCreate;
      return { mailto: window.__mailto, expect: then.toLocaleDateString() };
    });
    const { body } = partsOf(out.mailto);
    t.soft(new RegExp('Reported: ' + out.expect.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(body),
      'something out since before today says which day it was reported', body);
    t.soft(/since /.test(body), 'and the follow-up line dates it rather than counting hours', body);
    t.soft(!/\bout \d+[dhm]/.test(body), 'still no out-for tag', body);
    t.soft(!/\d{1,2}:\d{2}/.test(body), 'and still no time of day', body);
    t.soft(/VP-77120/.test(body), 'with their own ticket number on it', body);
  });

  // ---- Backing out ----------------------------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page) => {
    const nothing = await page.evaluate(async () => {
      appPrompt = async () => null;
      appConfirm = async () => false;      // no, nothing else, don't try again
      appAlert = async () => {};
      await handleViapathClick();
      return viapathIssues.length;
    });
    t.eq(nothing, 0, 'cancelling the first question leaves nothing behind');

    const noItem = await page.evaluate(async () => {
      appPrompt = async () => '4B';
      appSelect = async () => null;
      appConfirm = async () => false;
      appAlert = async () => {};
      await handleViapathClick();
      return viapathIssues.length;
    });
    t.eq(noItem, 0, 'and so does cancelling the second');
  });
};
