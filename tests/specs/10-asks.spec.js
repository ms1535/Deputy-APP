'use strict';
// "An inmate asks for something, but you're not going to get it until you do your next round,
// I forget things here and there."
//
// So this is not a notepad -- a notepad is another thing to remember to read. It lives under
// the round button, which is the one place the deputy is certainly looking at the moment they
// get up, and it is not on screen at all until somebody has asked for something.

const { withApp } = require('../lib');

const ROSTER = `
  currentRoster = [
    { id: '2604517', cell: '1A', name: 'ALPHA, ANDREW', tags: [] },
    { id: '2604519', cell: '1C', name: "O'BRIEN, CHARLES", tags: [] }
  ];
  renderRoster('');
`;

const answerPrompt = async (page, text) => {
  await page.waitForFunction(() => document.getElementById('modalOverlay').classList.contains('open'),
    null, { timeout: 5000 });
  await page.evaluate((t) => {
    // Whichever box the prompt is showing. This one is a textarea now: a request list gets
    // dictated on the floor and pasted in at the desk, and a single-line input eats the
    // newlines out of it.
    const box = ['modalText', 'modalInput']
      .map((id) => document.getElementById(id))
      .find((el) => el && el.style.display !== 'none');
    box.value = t;
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    bs[bs.length - 1].click();
  }, text);
  await page.waitForTimeout(250);
};

const events = (page) => page.evaluate(() => log.filter((e) => e.type === 'event').map((e) => e.text));
const box = (page) => page.evaluate(() => {
  const el = document.getElementById('asksBox');
  return {
    shown: el.style.display !== 'none' && el.getBoundingClientRect().height > 0,
    title: document.getElementById('asksTitle').textContent,
    text: document.getElementById('asksList').textContent.replace(/\s+/g, ' ').trim(),
    old: el.classList.contains('has-old'),
  };
});

exports.name = 'things somebody asked for';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    await page.evaluate(ROSTER);

    // Nothing asked for yet: it takes up no room at all.
    t.soft((await box(page)).shown === false, 'invisible until somebody asks for something');
    t.soft(await page.evaluate(() => {
      const b = document.getElementById('btnAsk');
      return !!b && b.getBoundingClientRect().height > 0;
    }), 'but there is always a way to add the first one');

    // Typed the way you'd say it.
    await page.evaluate(() => { addAsk(); });
    await answerPrompt(page, '1C grievance form');
    let v = await box(page);
    t.soft(v.shown, 'it appears as soon as there is something on it');
    t.soft(/1C/.test(v.text) && /O'BRIEN, CHARLES/.test(v.text) && /grievance form/.test(v.text),
      'it shows the cell, the name, and what they want', v.text);
    t.soft(/just now|0m ago/.test(v.text), 'and how long ago they asked', v.text);
    t.soft(/REQUEST TAKEN: 1C -- O'BRIEN, CHARLES -- grievance form/.test((await events(page)).join('|')),
      'the log line carries both as well', (await events(page)).slice(-1)[0]);

    // The other end of it: type the NAME and the cell comes with it.
    await page.evaluate(() => { addAsk(); });
    await answerPrompt(page, 'obrien wants his property');
    v = await box(page);
    t.soft(/1C/.test(v.text) && /wants his property/.test(v.text),
      'typing the name fills in the cell', v.text);
    t.soft(/REQUEST TAKEN: 1C -- O'BRIEN, CHARLES -- wants his property/.test((await events(page)).join('|')),
      'and the log gets both from a name too', (await events(page)).slice(-1)[0]);
    await page.evaluate(() => { doneAsk(asks[asks.length - 1].id); });
    await page.waitForTimeout(200);

    // A cell that isn't on the roster is still kept -- an entry you have to fight is an entry
    // written on the back of a hand instead.
    await page.evaluate(() => { addAsk(); });
    await answerPrompt(page, 'call maintenance about the dayroom light');
    v = await box(page);
    t.soft(/call maintenance about the dayroom light/.test(v.text),
      'something with no cell in it is kept as typed', v.text);
    t.soft(/\(2\)/.test(v.title), 'the count is on the heading', v.title);

    // 2A isn't on this roster but reads like a cell, so it still leads the row.
    await page.evaluate(() => { addAsk(); });
    await answerPrompt(page, '2A wants to see medical');
    t.soft(/2A/.test((await box(page)).text), 'anything shaped like a cell leads the row');

    // A name that lands on two men is not guessed at -- picking the wrong one is worse than
    // leaving the note exactly as it was typed.
    await page.evaluate(() => {
      currentRoster.push({ id: '9', cell: '4D', name: 'ALPHA, BERNARD', tags: [] });
      addAsk();
    });
    await answerPrompt(page, 'alpha needs a form');
    let amb = await box(page);
    t.soft(/alpha needs a form/.test(amb.text), 'an ambiguous name is kept as typed', amb.text);
    t.soft(!/4D/.test(amb.text), 'and no cell is invented for it', amb.text);
    await page.evaluate(() => {
      doneAsk(asks[asks.length - 1].id);
      currentRoster = currentRoster.filter((r) => r.cell !== '4D');
    });
    await page.waitForTimeout(200);

    // Waiting gets louder, because forgetting is the whole failure.
    await page.evaluate(() => {
      asks[0].atMs = Date.now() - 50 * 60000;    // stale
      asks[1].atMs = Date.now() - 100 * 60000;   // old
      renderAsks();
    });
    const aged = await page.evaluate(() => ({
      stale: !!document.querySelector('.ask-row.stale'),
      old: !!document.querySelector('.ask-row.old'),
      boxWarns: document.getElementById('asksBox').classList.contains('has-old'),
      text: document.getElementById('asksList').textContent.replace(/\s+/g, ' '),
    }));
    t.soft(aged.stale, 'one left a while goes amber');
    t.soft(aged.old, 'one left a long while goes red');
    t.soft(aged.boxWarns, 'and the whole box says so');
    t.soft(/1h 40m ago/.test(aged.text), 'long waits read in hours', aged.text);

    // Sorted.
    await page.evaluate(() => doneAsk(asks[1].id));
    await page.waitForTimeout(300);
    const ev = (await events(page)).join('|');
    t.soft(/REQUEST SORTED: call maintenance about the dayroom light \(waited 1h 40m\)/.test(ev),
      'sorting it records how long they waited', (await events(page)).slice(-1)[0]);
    t.soft(await page.evaluate(() => asks.length === 2), 'and it comes off the list');

    // Follows the inmate to a new cell.
    await page.evaluate(() => { asks.forEach((a) => { if (a.cell === '1C') a.cell = '3B'; }); renderAsks(); });
    t.soft(/3B/.test((await box(page)).text), 'a request follows the inmate if he moves');

    // Clear the rest: back to taking up nothing.
    await page.evaluate(() => { [...asks].forEach((a) => doneAsk(a.id)); });
    await page.waitForTimeout(300);
    t.soft((await box(page)).shown === false, 'gone again once everything is done');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Where an escort can be going. Dentist and X-Ray were missing and were being typed into
  // "Other..." every time, which puts free text on the movement sheet where a fixed word
  // belongs -- "x-ray", "xray" and "X Ray" are the same trip and shouldn't be three strings.
  await withApp(base, {}, async (page) => {
    const dests = await page.evaluate(() => ESCORT_DESTINATIONS);
    ['Court', 'Pro Visit', 'Medical', 'Dentist', 'X-Ray', 'Hospital', 'Programs'].forEach((d) =>
      t.soft(dests.includes(d), `escort destinations include ${d}`, JSON.stringify(dests)));
    t.soft(dests.indexOf('Dentist') > dests.indexOf('Medical')
        && dests.indexOf('X-Ray') < dests.indexOf('Hospital'),
      'the two new ones sit with the other medical trips', JSON.stringify(dests));
  });

  // It has to survive the shift being handed over -- that is half the point of writing it down.
  await withApp(base, {
    init: `localStorage.setItem('jail_asks', ${JSON.stringify(JSON.stringify([
      { id: 1, cell: '1A', what: 'razor for court in the morning', atMs: Date.now() - 20 * 60000 },
    ]))});`,
  }, async (page) => {
    await page.waitForTimeout(500);
    const v = await box(page);
    t.soft(v.shown, 'a request left by the last shift is there when the app opens');
    t.soft(/razor for court in the morning/.test(v.text), 'with what they wanted', v.text);
    t.soft(/20m ago/.test(v.text), 'and how long it has been waiting', v.text);
  });
};
