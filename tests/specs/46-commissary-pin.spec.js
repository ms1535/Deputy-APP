'use strict';
// "Might as well throw in a button to do inmate commissary pin changes that I have to send an
//  email for."
//
// A man comes to the door and says he cannot get into the commissary app. The deputy writes the
// same email every time -- same four people at Commissary, same sentence, and only the name, the
// SO number and the new PIN change:
//
//     Commissary App Pin Change Inmate - Montgomery, Shamar
//     Inmate Montgomery, Shamar #0093341 - would like their pin reset to 19821982
//
// Short enough that nobody automated it and frequent enough that everybody does it slightly
// differently. The risk is not the typing, it is the SO number: Commissary reset the PIN against
// that number, so one wrong digit resets a different man's account. Everything except the PIN is
// now read off the roster rather than typed.

const { withApp } = require('../lib');

const seeded = `localStorage.setItem('jail_inventory_done','skip');`;

const ROSTER = `
  currentRoster = [
    { id: '0093341', cell: '3E', name: 'MONTGOMERY, SHAMAR', tags: [] },
    { id: '', cell: '4A', name: 'NONUMBER, NIGEL', tags: [] },
  ];
  saveRosterData(); filterRoster();
`;

// One press of the button. `who` and `pin` are what gets typed.
const press = (page, { who, pin, send = true }) => page.evaluate(async (a) => {
  window.__said = [];
  window.__mail = '';
  let p = 0;
  const answers = [a.who, a.pin];
  appPrompt = async () => (p < answers.length ? answers[p++] : null);
  appAlert = async (m) => { window.__said.push('ALERT: ' + m); };
  appConfirm = async (m) => { window.__said.push(m); return a.send; };
  appSelect = async () => null;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { window.__mail = this.href; };
  await handleCommissaryPinClick();
  HTMLAnchorElement.prototype.click = click;
  const url = window.__mail ? new URL(window.__mail) : null;
  return {
    said: window.__said,
    sent: !!window.__mail,
    to: url ? decodeURIComponent(url.pathname) : '',
    cc: url ? url.searchParams.get('cc') : '',
    subject: url ? url.searchParams.get('subject') : '',
    body: url ? url.searchParams.get('body') : '',
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, { who, pin, send });

exports.name = 'the commissary PIN email writes itself';

exports.run = async (base, t) => {
  // ---- The ordinary one ---------------------------------------------------------------------
  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);
    const out = await press(page, { who: '3E', pin: '19821982' });

    t.soft(out.sent, 'the email opens', JSON.stringify(out.said));
    t.eq(out.subject, 'Commissary App Pin Change Inmate - MONTGOMERY, SHAMAR',
      'with the subject Commissary already recognises');
    t.soft(/Inmate MONTGOMERY, SHAMAR #0093341 - would like their pin reset to 19821982/
      .test(out.body || ''),
      'and the body they already send, with the SO number read off the roster', out.body);
    t.soft(!/Deputy|Karnes|Fisher/i.test(out.body || ''),
      'no sign-off or address block -- Outlook puts the signature under this, and text written '
      + 'from here would sit above it reading like somebody else typed it', out.body);

    t.soft(/vavolpe@franklincountyohio\.gov/.test(out.to), 'addressed to Commissary', out.to);
    for (const who of ['cxdevoe', 'christina.kirk', 'kasey.coreno']) {
      t.soft(new RegExp(who).test(out.cc || ''), `with ${who} on it`, out.cc);
    }

    // Read back before it goes, because the PIN is the one thing typed rather than looked up.
    t.soft(out.said.some((m) => /Check the PIN/.test(m)),
      'and the whole thing is shown before it opens', JSON.stringify(out.said));
    t.soft(out.said.some((m) => /19821982/.test(m)), 'PIN included in that read-back',
      JSON.stringify(out.said));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The PIN never goes in the log ----------------------------------------------------------
  // The shift log is exported, printed and carried on the share. A working PIN sitting in it is
  // a way into a man's commissary account for anybody who picks the sheet up.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await press(page, { who: 'montgomery', pin: '19821982' });
    t.soft(/COMMISSARY PIN CHANGE EMAILED: MONTGOMERY, SHAMAR \(3E\) SO# 0093341/
      .test(out.events.join('|')),
      'the log records that it was done, and for whom', out.events.slice(-1)[0]);
    t.soft(!out.events.join('|').includes('19821982'),
      'but the PIN itself is not written down anywhere the log goes',
      out.events.slice(-1)[0]);
  });

  // ---- The SO number is the thing that must not be wrong ----------------------------------------
  // Commissary reset against that number. A man with no number on his row would have somebody
  // guessing which inmate this is, so it stops rather than sending a half-identified request.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await press(page, { who: '4A', pin: '1234' });
    t.soft(!out.sent, 'an inmate with no SO number does not get an email sent about him',
      JSON.stringify(out));
    t.soft(out.said.some((m) => /no SO number/.test(m)),
      'and the deputy is told why', JSON.stringify(out.said));
    t.soft(out.said.some((m) => /Import the roster again/.test(m)),
      'with what to do about it', JSON.stringify(out.said));
  });

  // Somebody who is not on the roster at all.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await press(page, { who: 'nobody-here', pin: '1234' });
    t.soft(!out.sent, 'and neither does a name the roster does not know', JSON.stringify(out));
    t.soft(out.said.some((m) => /Nobody on the roster matches/.test(m)),
      'said plainly', JSON.stringify(out.said));
  });

  // ---- What it refuses to send ------------------------------------------------------------------
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);

    const noPin = await press(page, { who: '3E', pin: 'not a number' });
    t.soft(!noPin.sent, 'a PIN with no digits in it is not sent', JSON.stringify(noPin));
    t.soft(noPin.said.some((m) => /numbers only/.test(m)), 'and says so', JSON.stringify(noPin.said));

    const backedOut = await press(page, { who: '3E', pin: '1982', send: false });
    t.soft(!backedOut.sent, 'and saying no at the read-back sends nothing',
      JSON.stringify(backedOut));
    const quiet = await page.evaluate(() =>
      log.filter((e) => /COMMISSARY/.test(e.text || '')).length);
    t.eq(quiet, 0, 'with nothing in the log to say it happened');
  });

  // Cancelling either question leaves no trace.
  await withApp(base, { init: seeded }, async (page) => {
    await page.evaluate(ROSTER);
    const out = await page.evaluate(async () => {
      const counts = [];
      for (const stop of [0, 1]) {
        let p = 0;
        window.__mail = '';
        appPrompt = async () => (p++ === stop ? null : '3E');
        appAlert = async () => {};
        appConfirm = async () => true;
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { window.__mail = this.href; };
        await handleCommissaryPinClick();
        HTMLAnchorElement.prototype.click = click;
        counts.push(window.__mail ? 1 : 0);
      }
      return { counts, logged: log.filter((e) => /COMMISSARY/.test(e.text || '')).length };
    });
    t.soft(JSON.stringify(out.counts) === '[0,0]',
      'cancelling who, or cancelling the PIN, sends nothing', JSON.stringify(out.counts));
    t.eq(out.logged, 0, 'and writes nothing to the log');
  });

  // ---- There is a way to reach it ----------------------------------------------------------------
  await withApp(base, { init: seeded }, async (page) => {
    const btn = await page.evaluate(() => {
      const b = document.getElementById('btnCommissary');
      if (!b) return { there: false };
      const r = b.getBoundingClientRect();
      return { there: true, text: b.textContent.trim(), drawn: r.width > 0 && r.height > 0,
               title: b.getAttribute('title') || '',
               calls: (b.getAttribute('onclick') || '').includes('handleCommissaryPinClick') };
    });
    t.eq(btn.there, true, 'the button exists');
    t.soft(btn.drawn && btn.calls, 'and is wired to the flow', JSON.stringify(btn));
    // Short on the face, because it shares a row three-up and a label that wraps makes its
    // button taller than the two beside it. The full name is on the hover.
    t.soft(/commissary/i.test(btn.text), 'named the way somebody would look for it', btn.text);
    t.soft(/pin/i.test(btn.title), 'with what it actually does on the hover', btn.title);
  });
};
