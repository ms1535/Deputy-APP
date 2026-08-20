'use strict';
// "Would combining the someone needs to be somewhere and someone asked for something be
//  helpful?"
//
// The lists themselves, no. They are opposite by construction: a request counts UP, where red
// means you have ignored it for an hour, and an appointment counts DOWN, where red means the
// time has passed. Merged, the same colour would mean two different things on adjacent rows,
// they would have no honest sort order between them, and half the rows would carry a SEND
// button that starts a real escort while the other half would not.
//
// The way IN, yes. Two buttons that both open by asking "who?" make the deputy sort out the
// app's categories before they can write down what just happened, and that is the same fault
// as OK/Cancel one level up. Typing a time is how a person says "this one has a clock on it",
// so the request box listens for one and offers to move the note across.
//
// Which puts all the risk in one place: a jail line is full of numbers that are not times.
// "2C wants 3 request forms." "Needs form 108." "Cell 15 light out." Grabbing one of those is
// worse than never having built this, so most of what follows is about what must NOT be read
// as a clock.

const { withApp } = require('../lib');

const ROSTER = `
  currentRoster = [
    { id: 'SO1', cell: '1C', name: "O'BRIEN, CHARLES", tags: [] },
    { id: 'SO2', cell: '2C', name: 'MEDINA, LUIS', tags: [] },
  ];
`;

// What the parser makes of a line, without going near the UI.
const read = (page, line) => page.evaluate((s) => {
  const t = parseAskTime(s);
  if (!t) return null;
  const d = new Date(t.dueMs);
  const pad = (n) => String(n).padStart(2, '0');
  return { hhmm: pad(d.getHours()) + ':' + pad(d.getMinutes()), rest: t.rest,
           matched: t.matched, inMins: Math.round((t.dueMs - Date.now()) / 60000) };
}, line);

// One press of the request button, answering the prompts as given.
const ask = (page, { line, yes = true, what = null }) => page.evaluate(async (a) => {
  eval(a.roster);
  window.__asked = [];
  let p = 0;
  const answers = [a.line].concat(a.what == null ? [] : [a.what]);
  appPrompt = async (m, dv, title) => {
    window.__asked.push(title);
    return p < answers.length ? answers[p++] : null;
  };
  appConfirm = async (m, title) => { window.__asked.push(title); return a.yes; };
  appAlert = async () => {};
  await addAsk();
  return {
    asked: window.__asked,
    asks: asks.map((x) => ({ cell: x.cell, name: x.name, what: x.what })),
    appts: appointments.map((x) => ({ cell: x.cell, name: x.name, so: x.so, where: x.where,
                                      inMins: Math.round((x.dueMs - Date.now()) / 60000) })),
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
}, { line, yes, what, roster: ROSTER });

exports.name = 'a request with a time in it is an appointment';

exports.run = async (base, t) => {
  // ---- The numbers that must NEVER be read as a clock ------------------------------------
  // This is the half that decides whether the feature is worth having. Every one of these is
  // a line somebody would really type on this post.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      for (const [line, why] of [
        ['2C wants 3 request forms', 'a quantity is not a time'],
        ['1C needs form 108', 'and neither is a form number'],
        ['cell 15 light out', 'or a cell number'],
        ['1C wants his property SHR-CC-136', 'or a form code with digits glued into it'],
        ['2C asked about SO 2601234', 'or an SO number'],
        ['1C wants 2 blankets', 'a bare two is not half past anything'],
        ['grievance form for 1C', 'a cell at the end is still a cell'],
        ['1C booking 20260803009', 'and a booking number is not a time'],
      ]) {
        t.soft((await read(page, line)) === null, why, JSON.stringify(await read(page, line)));
      }

      // Three bare digits look exactly like a form number, so they are only a time when the
      // line says so out loud.
      t.soft((await read(page, '1C wants form 230')) === null,
        'three bare digits are a form number, not twenty to three',
        JSON.stringify(await read(page, '1C wants form 230')));
      t.soft((await read(page, '1C attorney at 230')) !== null,
        '"at" is what makes the same three digits a time',
        JSON.stringify(await read(page, '1C attorney at 230')));

      // And a four-digit number that is not a real clock reading is not one.
      t.soft((await read(page, '1C form 1499')) === null,
        '1499 is not on any clock', JSON.stringify(await read(page, '1C form 1499')));
      t.soft((await read(page, '1C court 1430')) !== null, 'but 1430 is');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- The ways somebody actually writes a time ---------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    for (const [line, hhmm, rest, why] of [
      ['1C attorney visit 1430', '14:30', '1C attorney visit', 'four digits, military, which is how it comes over the phone'],
      ['1C attorney visit at 14:30', '14:30', '1C attorney visit', 'with a colon and an "at"'],
      ['1C interview 2:30pm', '14:30', '1C interview', 'or how a person says it'],
      ['1C interview 2:30 p.m.', '14:30', '1C interview', 'with the full stops'],
      ['1C court 9am', '09:00', '1C court', 'an hour on its own, when it says am'],
      ['2C medical @ 0830', '08:30', '2C medical', 'and an at-sign is an "at"'],
    ]) {
      const v = await read(page, line);
      t.soft(v && v.hhmm === hhmm, why, JSON.stringify(v));
      t.soft(v && v.rest === rest, `and the time comes out of the note -- "${rest}"`,
        v && v.rest);
    }

    // A bare "2:30" could be either half of the day, so it means the next one to come round.
    // "0830" said what it meant and is left alone.
    const both = await page.evaluate(() => {
      const pad = (n) => String(n).padStart(2, '0');
      const hh = (s) => { const d = new Date(parseAskTime(s).dueMs);
                          return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
      const now = new Date();
      return { hour: now.getHours(), loose: hh('1C court 2:30'), tight: hh('1C court 0230') };
    });
    // Worked out the same way a person would rather than with a hand-written cutoff: of the two
    // readings, whichever comes round next. At half one in the morning that is 02:30, which a
    // "before 14:28 means 14:30" rule got wrong -- and the suite runs at every hour there is.
    const wantLoose = await page.evaluate(() => {
      const now = new Date();
      const at = (h) => { const d = new Date(now); d.setHours(h, 30, 0, 0); return d.getTime(); };
      const floor = now.getTime() - 2 * 60000;
      const pick = [at(2), at(14)].map((t) => (t >= floor ? t : t + 86400000)).sort((a, b) => a - b)[0];
      const d = new Date(pick);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    });
    t.soft(both.loose === wantLoose,
      'a bare 2:30 is the next 2:30 there is, morning or afternoon',
      JSON.stringify({ got: both.loose, want: wantLoose, hour: both.hour }));
    t.soft(both.tight === '02:30',
      'while 0230 is half two in the morning, because that is what it says',
      JSON.stringify(both));

    // Never in the past. An appointment that has already happened is not one.
    const future = await page.evaluate(() => {
      const d = new Date(Date.now() - 90 * 60000);
      const pad = (n) => String(n).padStart(2, '0');
      const t = parseAskTime('1C court ' + pad(d.getHours()) + pad(d.getMinutes()));
      return Math.round((t.dueMs - Date.now()) / 60000);
    });
    t.soft(future > 0, 'a time that has already gone today is read as tomorrow',
      String(future));
  });

  // ---- What it does with one -------------------------------------------------------------------
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` },
    async (page, pageErrors) => {
      const out = await ask(page, { line: '1C attorney visit 1430' });
      t.soft(out.asked.includes('Is There A Time On It?'),
        'a time in the line gets asked about rather than acted on silently',
        JSON.stringify(out.asked));
      t.eq(out.asks.length, 0, 'saying yes does not leave a request behind as well');
      t.eq(out.appts.length, 1, 'it goes on the appointment list');
      t.eq(out.appts[0].cell, '1C', 'against the cell it named');
      t.eq(out.appts[0].name, "O'BRIEN, CHARLES", 'and the man in it');
      t.eq(out.appts[0].so, 'SO1', 'with his SO number, for the movement sheet');
      t.eq(out.appts[0].where, 'attorney visit',
        'and what is left after the time comes out is what he has got');

      // Word for word the line the SOMEWHERE TO BE button writes. Which button somebody
      // pressed is not a fact about the post.
      t.soft(/DUE OUT: O'BRIEN, CHARLES \(1C\) -- attorney visit at \d\d:\d\d/
        .test(out.events.join('|')),
        'and the log reads the same as if it had gone in the other way',
        out.events.slice(-1)[0]);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Saying no is the whole safety net, and it must give back the line EXACTLY as typed --
  // numbers included, because the number is why it was asked about.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: '2C wants 1430 forms', yes: false });
    t.eq(out.appts.length, 0, 'saying no makes no appointment');
    t.eq(out.asks.length, 1, 'and keeps the request');
    t.eq(out.asks[0].what, 'wants 1430 forms',
      'with the number still in it -- the note comes back as typed, not as understood');
    t.eq(out.asks[0].cell, '2C', 'and still against the cell');
  });

  // ---- A line with no inmate in it -----------------------------------------------------------
  // SOMEWHERE TO BE is a list of men who have to be somewhere. "Ring the sergeant at 1430" has
  // a time and no inmate, so there is nothing to offer and nothing is asked. A question with no
  // useful answer is worse than no question.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: 'ring the sergeant at 1430' });
    t.soft(!out.asked.includes('Is There A Time On It?'),
      'a timed note about nobody is not offered as an appointment', JSON.stringify(out.asked));
    t.eq(out.appts.length, 0, 'nothing goes on the appointment list');
    t.eq(out.asks.length, 1, 'and it stays a request, exactly as it did before any of this');
    t.eq(out.asks[0].what, 'ring the sergeant at 1430', 'untouched');
  });

  // ---- A cell and a time and nothing else ------------------------------------------------------
  // "1C 1430" is a real thing to type when the phone is going. An appointment with no purpose
  // on it tells the next deputy nothing, so that one question does get asked.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const got = await ask(page, { line: '1C 1430', what: 'classification' });
    t.eq(got.appts.length, 1, 'it still becomes an appointment');
    t.eq(got.appts[0].where, 'classification', 'once it knows what for');
    t.soft(got.asked.filter((x) => x === 'Somewhere To Be').length === 1,
      'asked once, and only when there was nothing left to go on',
      JSON.stringify(got.asked));

    // Backing out of that question must not lose what they typed.
    const backedOut = await page.evaluate(async (roster) => {
      eval(roster);
      asks = []; appointments = [];
      let p = 0;
      const answers = ['1C 1430', null];
      appPrompt = async () => (p < answers.length ? answers[p++] : null);
      appConfirm = async () => true;
      appAlert = async () => {};
      await addAsk();
      return { asks: asks.map((x) => x.what), appts: appointments.length };
    }, ROSTER);
    t.eq(backedOut.appts, 0, 'backing out of it makes no appointment');
    t.soft(JSON.stringify(backedOut.asks) === '["1430"]',
      'and the note is kept as a request rather than thrown away',
      JSON.stringify(backedOut.asks));
  });

  // ---- The ordinary line, which is most of them -------------------------------------------------
  // The one-prompt path is the fastest thing in the app and the reason the box gets used at
  // all. Nothing with no time in it may gain a single extra press.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: '1C grievance form' });
    t.eq(out.asked.length, 1, 'a plain request is still one question and no more');
    t.eq(out.asks.length, 1, 'and lands on the request list');
    t.eq(out.appts.length, 0, 'with nothing on the appointment list');
    t.soft(/REQUEST TAKEN: 1C -- O'BRIEN, CHARLES -- grievance form/.test(out.events.join('|')),
      'and the log line is unchanged', out.events.slice(-1)[0]);
  });

  // ---- A list, pasted in one go ------------------------------------------------------------------
  // Notes get dictated on the floor and read back at the desk, so what lands in this box is
  // often five lines at once. The prompt was a single-line input, which silently eats newlines
  // -- five requests arrived as one run-on sentence that could not be ticked off separately.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line:
      '1C grievance form\n'
      + '2C wants to see medical\n'
      + 'shower in 1C running cold' });
    t.eq(out.asks.length, 3, 'three lines become three requests, not one');
    t.eq(out.asks[0].what, 'grievance form', 'each one split as if it had been typed alone');
    t.eq(out.asks[1].cell, '2C', 'with its own cell');
    t.eq(out.asks[2].what, 'shower in 1C running cold',
      'and a line that names no leading cell is kept as written');
    t.eq(out.appts.length, 0, 'nothing with no time on it goes near the appointment list');
  });

  // What a to-do app puts on the front of a line when you copy it.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line:
      '- 1C grievance form\n'
      + '* 2C wants to see medical\n'
      + '1. 1C property\n'
      + '[ ] 2C razor\n'
      + '\u2022 1C haircut\n'
      + '\n'
      + '   \n' });
    t.eq(out.asks.length, 5, 'bullets, stars, numbering, checkboxes and blank lines all handled');
    t.soft(out.asks.every((a) => !/^[-*\u2022[\d]/.test(a.what)),
      'and none of the markers survive into the note', JSON.stringify(out.asks.map((a) => a.what)));
  });

  // ---- Times in a pasted list are ONE question ------------------------------------------------
  // Five lines with three times must not be three separate dialogs. A question per line is how
  // a deputy learns to click through them.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line:
      '1C grievance form\n'
      + '1C attorney visit 1430\n'
      + '2C wants to see medical\n'
      + '2C court 1500' });
    const timeQuestions = out.asked.filter((x) => x === 'Is There A Time On It?').length;
    t.eq(timeQuestions, 1, 'one question covers every line that has a clock in it');
    t.eq(out.appts.length, 2, 'and both timed lines become appointments');
    t.eq(out.asks.length, 2, 'while the two without times stay as requests');
    t.soft(out.appts.some((a) => a.where === 'attorney visit')
        && out.appts.some((a) => a.where === 'court'),
      'each keeping its own purpose', JSON.stringify(out.appts));
  });

  // Saying no to the batch leaves every line as typed, times and all.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: '1C attorney visit 1430\n2C court 1500', yes: false });
    t.eq(out.appts.length, 0, 'no appointments');
    t.eq(out.asks.length, 2, 'both stay requests');
    t.soft(out.asks.every((a) => /1430|1500/.test(a.what)),
      'with the times still in the text, because that is what was typed',
      JSON.stringify(out.asks.map((a) => a.what)));
  });

  // A line with a time but nobody in it is never counted in the question -- SOMEWHERE TO BE is
  // a list of men who have to be somewhere.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: 'ring the sergeant at 1430\n1C attorney visit 1500' });
    t.eq(out.appts.length, 1, 'only the one about an inmate becomes an appointment');
    t.eq(out.asks.length, 1, 'the other stays a request');
    t.eq(out.asks[0].what, 'ring the sergeant at 1430', 'untouched');
  });

  // ---- The single line is untouched --------------------------------------------------------------
  // One request typed by hand is still the fastest thing in the app and must not gain a press.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const out = await ask(page, { line: '1C grievance form' });
    t.eq(out.asked.length, 1, 'still one question and no more');
    t.eq(out.asks.length, 1, 'and one request');
  });
};
