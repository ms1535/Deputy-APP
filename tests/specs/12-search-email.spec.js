'use strict';
// Emailing the day's cell searches to the shift's supervisor.
//
// Each shift sends theirs to a different sergeant, so one hard-coded address would be wrong for
// two shifts out of three. The addresses live in Post Settings, one per shift, and the app picks
// whichever matches the hours being worked.
//
// The body is left empty on purpose. The searches go as the filled PDFs, attached by hand --
// a page cannot attach a file to an email -- and a body listing them as well would be the same
// information twice for the sergeant to reconcile against the attachments.

const { withApp } = require('../lib');

const seed = `localStorage.setItem('jail_inventory_done','skip');`;

// Catches the mailto instead of letting the browser try to open a mail client.
const catchMailto = () => {
  window.__mailto = null;
  const realClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (String(this.href).startsWith('mailto:')) { window.__mailto = this.href; return; }
    return realClick.apply(this, arguments);
  };
};

const setup = (shiftStart) => `
  document.getElementById('officerInput').value = 'Dep. Smith #402';
  document.getElementById('postInput').value = 'E5';
  document.getElementById('shiftStartInput').value = ${JSON.stringify(shiftStart)};
  searchEmails = { A: 'sgt.first@example.gov', B: 'sgt.second@example.gov', C: '' };
  storageSet('jail_search_emails', JSON.stringify(searchEmails));
  log = [
    { type: 'event', time: new Date(), text: 'CELL SEARCH CONDUCTED: 1A -- all conditions good' },
    { type: 'event', time: new Date(), text: 'RANDOM SHAKEDOWN CONDUCTED: 2C' },
    { type: 'event', time: new Date(), text: 'MED PASS COMPLETED' }
  ];
`;

const mailto = (page) => page.evaluate(() => {
  const raw = window.__mailto;
  if (!raw) return null;
  const [to, qs] = raw.replace(/^mailto:/, '').split('?');
  const p = new URLSearchParams(qs || '');
  return { to: decodeURIComponent(to), subject: p.get('subject') || '', body: p.get('body') || '' };
});

exports.name = 'emailing the cell searches, per shift';

exports.run = async (base, t) => {
  // ---- first shift ----------------------------------------------------------------------
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page, pageErrors) => {
    await page.evaluate(setup('07:00'));
    await page.evaluate(() => { emailCellSearches(); });
    await page.waitForTimeout(400);

    const m = await mailto(page);
    t.soft(!!m, 'it opens an email');
    t.soft(m && m.to === 'sgt.first@example.gov', 'addressed to the ACO sergeant', m && m.to);
    t.soft(m && /E5 Cell Searches -- .* \(ACO\)/.test(m.subject), 'subject names the post, date and shift', m && m.subject);
    t.soft(m && !m.body, 'the body is left empty for the PDFs to be attached to', JSON.stringify(m && m.body));

    const logged = await page.evaluate(() => log.filter((e) => /CELL SEARCHES EMAILED/.test(e.text || '')).map((e) => e.text));
    t.soft(logged.length === 1, 'sending it goes in the shift log', JSON.stringify(logged));
    t.soft(/2 to sgt\.first@example\.gov/.test(logged[0] || ''), 'naming how many and to whom', logged[0]);
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- second shift, same button, different sergeant --------------------------------------
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page) => {
    await page.evaluate(setup('15:00'));
    await page.evaluate(() => { emailCellSearches(); });
    await page.waitForTimeout(400);
    const m = await mailto(page);
    t.soft(m && m.to === 'sgt.second@example.gov', 'BCO goes to the second shift sergeant', m && m.to);
    t.soft(m && /\(BCO\)/.test(m.subject), 'and the subject says which shift', m && m.subject);
  });

  // ---- a shift with no address saved says which box to fill in ----------------------------
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page) => {
    await page.evaluate(setup('23:00'));      // CCO, deliberately left blank
    await page.evaluate(() => { emailCellSearches(); });
    await page.waitForTimeout(400);
    const msg = await page.evaluate(() => document.getElementById('modalMessage').textContent);
    t.soft(await mailto(page) === null, 'no email is opened without an address');
    t.soft(/No supervisor address saved for CCO/.test(msg), 'it says whose is missing', msg);
    t.soft(/CCO cell searches go to/.test(msg), 'and names the box to fill in', msg);
  });

  // ---- nothing in the log ------------------------------------------------------------------
  // It still opens. The searches travel as attachments, so the log having nothing in it is not
  // a reason to refuse -- the deputy has the PDFs in hand either way.
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page) => {
    await page.evaluate(setup('07:00'));
    await page.evaluate(() => { log = []; emailCellSearches(); });
    await page.waitForTimeout(400);
    const m = await mailto(page);
    t.soft(!!m, 'it opens even with nothing logged');
    t.soft(m && m.to === 'sgt.first@example.gov', 'still addressed properly', m && m.to);
    t.soft(m && !m.body, 'and still an empty body');
  });

  // ---- the relief check picks it up --------------------------------------------------------
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page) => {
    await page.evaluate(setup('07:00'));
    const asked = await page.evaluate(async () => {
      postRole = 'holder';
      handoffDirHandle = { name: 'Deputy APP', kind: 'directory',
        queryPermission: async () => 'denied', requestPermission: async () => 'denied' };
      linkedHoldsApp = true; activeSharps = [];
      const p = saveHandoff(false);
      await new Promise((r) => setTimeout(r, 400));
      const open = document.getElementById('modalOverlay').classList.contains('open');
      const text = open ? document.getElementById('modalMessage').textContent : '';
      if (open) document.getElementById('modalActions').querySelectorAll('button')[0].click();
      await p;
      return { open, text };
    });
    t.soft(asked.open, 'handing over with searches unsent stops you');
    t.soft(/cell searches haven't been emailed/.test(asked.text), 'and says why', asked.text);

    // Send them, and it stops asking.
    await page.evaluate(() => { emailCellSearches(); });
    await page.waitForTimeout(400);
    const after = await page.evaluate(async () => {
      const p = saveHandoff(false);
      await new Promise((r) => setTimeout(r, 400));
      const open = document.getElementById('modalOverlay').classList.contains('open');
      const text = open ? document.getElementById('modalMessage').textContent : '';
      if (open) document.getElementById('modalActions').querySelectorAll('button')[0].click();
      await p;
      return { open, text };
    });
    t.soft(!after.open || !/cell searches/.test(after.text),
      'once sent, it stops nagging about them', after.text);
  });

  // ---- pasted straight out of Outlook -------------------------------------------------------
  // "Osborn, Ryan M." <rmosborn@franklincountyohio.gov> is what the address book hands you, and
  // pasting that whole string as the recipient means the mail never goes anywhere.
  await withApp(base, { init: seed + `(${catchMailto.toString()})();` }, async (page) => {
    const cleaned = await page.evaluate(() => [
      cleanEmail('"Osborn, Ryan M." <rmosborn@franklincountyohio.gov>'),
      cleanEmail('Osborn, Ryan M. <rmosborn@franklincountyohio.gov>'),
      cleanEmail('  rmosborn@franklincountyohio.gov  '),
      cleanEmail('<rmosborn@franklincountyohio.gov>'),
      cleanEmail(''),
    ]);
    t.soft(cleaned[0] === 'rmosborn@franklincountyohio.gov', 'a quoted Outlook paste is reduced to the address', cleaned[0]);
    t.soft(cleaned[1] === 'rmosborn@franklincountyohio.gov', 'an unquoted one too', cleaned[1]);
    t.soft(cleaned[2] === 'rmosborn@franklincountyohio.gov', 'a plain address is left alone', cleaned[2]);
    t.soft(cleaned[3] === 'rmosborn@franklincountyohio.gov', 'bare angle brackets too', cleaned[3]);
    t.soft(cleaned[4] === '', 'and empty stays empty');

    // End to end: paste the Outlook form into the box, and the mail is addressed properly.
    await page.evaluate(() => {
      document.getElementById('shiftStartInput').value = '07:00';
      document.getElementById('postInput').value = 'E5';
      const el = document.getElementById('searchEmailA');
      el.value = '"Osborn, Ryan M." <rmosborn@franklincountyohio.gov>';
      tidySearchEmail(el);
      log = [{ type: 'event', time: new Date(), text: 'CELL SEARCH CONDUCTED: 1A -- all conditions good' }];
      emailCellSearches();
    });
    await page.waitForTimeout(400);
    const m = await mailto(page);
    t.soft(m && m.to === 'rmosborn@franklincountyohio.gov',
      'and the email actually goes to the address, not the display name', m && m.to);
    t.soft(await page.evaluate(() => document.getElementById('searchEmailA').value) === 'rmosborn@franklincountyohio.gov',
      'the box tidies itself once you click away');
  });

  // ---- ACO comes pre-filled with the sergeant it was built for -----------------------------
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    const v = await page.evaluate(() => ({
      a: document.getElementById('searchEmailA').value,
      b: document.getElementById('searchEmailB').value,
      c: document.getElementById('searchEmailC').value,
    }));
    t.soft(v.a === 'rmosborn@franklincountyohio.gov', 'ACO starts with Sgt. Osborn', v.a);
    t.soft(v.b === '' && v.c === '', 'the other two shifts are left for whoever works them');
  });

  // ---- the cooldown has to see searches done by hand ---------------------------------------
  // The generator excludes anything searched in the last ten days. It only knows what went into
  // the history, and the typed path stored the cell raw where the form and the roster both
  // normalise -- so "01c" was filed as "01C", never matched "1C", and the cell could come back
  // up the next day.
  //
  // The typed path is the Cell Search checklist now: Ad-Hoc Search was replaced by it, and the
  // function behind that button was deleted once the suite noticed it had been reachable from
  // nothing for months. Same risk, same check, driven through the form that survived.
  await withApp(base, { init: seed }, async (page) => {
    const v = await page.evaluate(async () => {
      currentRoster = [{ id: '1', cell: '1C', name: 'X', tags: [] }, { id: '2', cell: '2A', name: 'Y', tags: [] }];
      searchHistory = []; saveSearches();
      appAlert = async () => {};
      appConfirm = async () => false;      // not retroactive to the current round
      // Filling the real SHR-CC-41 and writing it to the share is covered elsewhere and is not
      // what this is about -- what matters here is the cell that gets filed afterwards.
      getBlankCellSearchPdf = async () => new Uint8Array(1);
      ensurePdfLib = () => true;   // pdf-lib is evaluated on demand; it is not needed here
      window.PDFLib = { PDFDocument: { load: async () => ({
        getForm: () => ({
          getTextField: () => ({ setText() {} }),
          getCheckBox: () => ({ check() {}, uncheck() {} }),
          getFields: () => [],
        }),
        embedPng: async () => ({ width: 1, height: 1 }),
        getPage: () => ({ drawImage() {} }),
        save: async () => new Uint8Array(1),
      }) } };
      saveFormFile = async (b, f) => ({ where: 'the unit folder', note: '', name: f });
      await openCellSearch('1C');
      // Typed sloppily, the way somebody would at the desk.
      document.getElementById('csLocation').value = ' 01c ';
      await submitCellSearch().catch(() => {});
      return { stored: searchHistory.map((h) => h.cell), recent: [...getRecentSearchedCells()] };
    });
    t.soft(v.stored.includes('1C'), 'a search typed as "01c" is filed as 1C', JSON.stringify(v.stored));
    t.soft(v.recent.includes('1C'), 'so the ten-day cooldown actually sees it', JSON.stringify(v.recent));
  });

  // Old history written before that fix is brought into line when the app opens.
  await withApp(base, {
    init: seed + `localStorage.setItem('jail_search_history', ${JSON.stringify(JSON.stringify([
      { cell: '01C', timestamp: Date.now() }, { cell: '2 a', timestamp: Date.now() },
    ]))});`,
  }, async (page) => {
    await page.waitForTimeout(400);
    const cells = await page.evaluate(() => searchHistory.map((h) => h.cell));
    t.soft(cells.includes('1C') && cells.includes('2A'),
      'history saved before the fix is normalised on load', JSON.stringify(cells));
  });

  // ---- the addresses survive a reload ------------------------------------------------------
  await withApp(base, { init: seed }, async (page) => {
    await page.evaluate(() => {
      document.getElementById('searchEmailA').value = 'a@example.gov';
      document.getElementById('searchEmailC').value = 'c@example.gov';
      saveSearchEmails();
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof searchEmails !== 'undefined');
    await page.waitForTimeout(400);
    const v = await page.evaluate(() => ({
      a: document.getElementById('searchEmailA').value,
      b: document.getElementById('searchEmailB').value,
      c: document.getElementById('searchEmailC').value,
    }));
    t.soft(v.a === 'a@example.gov', 'the ACO address comes back', v.a);
    t.soft(v.c === 'c@example.gov', 'so does CCO', v.c);
    t.soft(v.b === '', 'and a shift left blank stays blank');
  });
};
