'use strict';
// The county network went down mid-shift and the question that came back was: where is my
// stuff, so I can print it and hand the post over? It wasn't anywhere printable. Everything
// that leaves this app -- the handoff file, the backups, the completed forms -- goes through
// the share, and the shift itself lives in browser storage, which is a database and not a
// sheet of paper. The relief dialog already assembled exactly the right list and then showed
// it in a modal that closes.
//
// So the pass-on goes on paper, off the same list the relief dialog reads, and nothing in it
// touches a folder.

const { withApp } = require('../lib');

// A folder handle where every call hangs -- the share, down.
const DEAD_SHARE = `
  const never = () => new Promise(() => {});
  window.__deadShare = {
    name: 'Deputy APP', kind: 'directory',
    queryPermission: never, requestPermission: never,
    getFileHandle: never, getDirectoryHandle: never,
    entries: () => ({ next: never, [Symbol.asyncIterator]() { return this; } }),
  };
`;

const sheet = (page) => page.evaluate(() => document.getElementById('printSheet').innerHTML);

// Puts something on the post to hand over, without going near a folder.
const seedPost = (page) => page.evaluate(() => {
  document.getElementById('postInput').value = 'E5';
  document.getElementById('officerInput').value = 'Simms #1535';
  activeEscorts.length = 0;
  activeEscorts.push({ name: 'ANDREWS, DREQUAN', cell: 'E5-05A', destination: 'Medical' });
  activeRec.length = 0;
  activeRec.push({ name: 'SAW, OUSMANE', cell: 'E5-04B' });
  asks.length = 0;
  asks.push({ cell: 'E5-01C', what: 'wants a grievance form' });
});

exports.name = 'a pass-on that goes on paper when the share cannot';

exports.run = async (base, t) => {

  // --------------------------------------------------------------------------
  // The sheet is built from the post, and it prints.
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    await seedPost(page);

    const printed = await page.evaluate(async () => {
      let called = 0;
      const real = window.print;
      window.print = () => { called++; };
      try { await printPassOn(); } finally { window.print = real; }
      return { called, html: document.getElementById('printSheet').innerHTML };
    });

    t.eq(printed.called, 1, 'pressing it prints once');
    t.ok(/Shift Pass-On/.test(printed.html), 'the sheet says what it is');
    t.ok(/E5/.test(printed.html), 'it carries the unit');
    t.ok(/Simms #1535/.test(printed.html), 'and who handed over');
    t.ok(/ANDREWS, DREQUAN/.test(printed.html) && /Medical/.test(printed.html),
      'somebody off the floor is on it, with where they went');
    t.ok(/SAW, OUSMANE/.test(printed.html), 'somebody out at rec is on it');
    t.ok(/grievance form/.test(printed.html), 'and what is still to do');
  });

  // --------------------------------------------------------------------------
  // The point of the whole thing: it works with the share down. Every folder
  // call here hangs forever, and the sheet must still come out.
  await withApp(base, { init: DEAD_SHARE }, async (page) => {
    await page.waitForTimeout(400);
    await seedPost(page);

    const printed = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      let called = 0;
      const real = window.print;
      window.print = () => { called++; };
      const started = Date.now();
      try { await printPassOn(); } finally { window.print = real; }
      return { called, ms: Date.now() - started,
               html: document.getElementById('printSheet').innerHTML };
    });

    t.eq(printed.called, 1, 'it still prints with the share down');
    t.ok(/ANDREWS, DREQUAN/.test(printed.html), 'and the sheet is complete');
    // If it touched the folder at all it would sit on the timeout instead.
    t.ok(printed.ms < 2000, 'it never waits on the folder', `took ${printed.ms}ms`);
  });

  // --------------------------------------------------------------------------
  // An empty post must not print a sheet that reads like nothing was recorded.
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    const html = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      activeEscorts.length = 0; activeRec.length = 0; asks.length = 0;
      viapathIssues.length = 0; archibusJobs.length = 0;
      Object.keys(lockdowns).forEach(k => delete lockdowns[k]);
      const real = window.print; window.print = () => {};
      try { await printPassOn(); } finally { window.print = real; }
      return document.getElementById('printSheet').innerHTML;
    });
    t.ok(/Nothing outstanding at the time of printing/.test(html),
      'a quiet post says so in words');
    t.ok(/nobody off the floor/.test(html),
      'and spells out what "nothing" covers, so a blank sheet is not read as an unfilled one');
  });

  // --------------------------------------------------------------------------
  // The sheet and the relief dialog read the same list. Two lists of the same
  // thing drift, and the one that drifts is the one nobody is looking at.
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    await seedPost(page);
    const both = await page.evaluate(async () => {
      const list = carryingList();
      const real = window.print; window.print = () => {};
      try { await printPassOn(); } finally { window.print = real; }
      const html = document.getElementById('printSheet').innerHTML;
      return { list, allOnSheet: list.every(item => html.indexOf(item.replace(/&/g, '&amp;')) !== -1) };
    });
    t.ok(both.list.length >= 3, 'there is a carrying list to compare against');
    t.ok(both.allOnSheet, 'every line the relief dialog would show is on the printed sheet');
  });

  // --------------------------------------------------------------------------
  // It goes in the shift log, because a handover on paper is still a handover
  // and the log is what gets read back afterwards.
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    await seedPost(page);
    const logged = await page.evaluate(async () => {
      const real = window.print; window.print = () => {};
      try { await printPassOn(); } finally { window.print = real; }
      return log.filter(e => /SHIFT PASS-ON SHEET PRINTED/.test(e.text || '')).map(e => e.text);
    });
    t.eq(logged.length, 1, 'printing it is logged');
    t.ok(/3 items handed over/.test(logged[0]),
      'and the log says how much was handed over', logged[0]);
  });

  // --------------------------------------------------------------------------
  // The timer is what the next deputy is answerable for first. It must read as
  // a time, not as the raw number of minutes the helper returns.
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);
    const line = await page.evaluate(async () => {
      window.timerLeftAtHandoff = () => 23.5;
      const real = window.print; window.print = () => {};
      try { await printPassOn(); } finally { window.print = real; }
      return document.getElementById('printSheet').innerHTML;
    });
    t.ok(!/23\.5/.test(line), 'no raw decimal minutes on a sheet somebody has to read');
    t.ok(/not running|minutes? until the first round/.test(line),
      'the timer line reads as a time or says it is not running');
  });
};
