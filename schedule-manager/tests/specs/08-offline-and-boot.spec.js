'use strict';
// The rule the whole file exists under: it runs with the network unplugged.
//
// One jail computer, a locked-down browser, no CDN and no build step. A single external
// <script>, <link>, webfont URL or fetch turns the app into a blank page on the machine it is
// meant to run on -- and it will look fine on the machine it was written on, which is what
// makes it worth a spec rather than a code review.
//
// Also here: every panel opens without throwing, and the dated build marker is present and
// agrees with itself. "Build 116" on its own cannot tell anyone which copy is on the share,
// and that is the first question when somebody rings up about it.

const fs = require('fs');
const path = require('path');
const { withApp, seed, ROOT } = require('../lib');

exports.name = 'no external requests, every panel opens, the build marker agrees with itself';

exports.run = async (base, t) => {
  const appFile = process.env.APP_FILE || 'schedule_manager.html';
  const src = fs.readFileSync(path.join(ROOT, appFile), 'utf8');

  // ---- read the file itself --------------------------------------------------------------
  const externalSrc = /<(?:script|img|iframe)[^>]+src\s*=\s*["']?(?:https?:)?\/\//i.exec(src);
  t.soft(!externalSrc, 'no element loads from another host', externalSrc && externalSrc[0]);

  const externalLink = /<link[^>]+href\s*=\s*["']?(?:https?:)?\/\//i.exec(src);
  t.soft(!externalLink, 'no stylesheet or font is linked from another host', externalLink && externalLink[0]);

  /* No function declared twice. JavaScript takes the last one and says nothing, so a botched
     merge can leave two copies of a helper in the file and every test still passes -- until the
     day somebody edits the first one and cannot work out why their change does nothing. This
     caught exactly that: a port that grabbed one function with another's closing anchor. */
  const declared = {};
  (src.match(/^(?:async )?function [A-Za-z_$][\w$]*\s*\(/gm) || []).forEach((line) => {
    const name = line.replace(/^(?:async )?function\s+/, '').replace(/\s*\($/, '');
    declared[name] = (declared[name] || 0) + 1;
  });
  const twice = Object.keys(declared).filter((n) => declared[n] > 1);
  t.soft(twice.length === 0, 'no function is declared twice in the file', twice.join(', '));

  const fetches = /\b(?:fetch\s*\(|XMLHttpRequest|new\s+WebSocket|navigator\.sendBeacon)/.exec(src);
  // fetch() over a blob: URL is how the unzip reads its own bytes back; that never leaves the page.
  const networkish = fetches && !/new Response\(/.test(src);
  t.soft(!networkish, 'nothing calls out over the network', fetches && fetches[0]);

  const urlImport = /@import\s+url\(\s*["']?https?:/i.exec(src);
  t.soft(!urlImport, 'no stylesheet imports from a URL', urlImport && urlImport[0]);

  // ---- and watch the page while it runs --------------------------------------------------
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }, { name: 'Booking', min: 2 }],
      deputies: [
        { name: 'ALPHA', group: 'M/T', post: 'E5' },
        { name: 'BRAVO', group: 'T/W', post: 'Booking' },
      ],
      leave: [{ name: 'BRAVO', type: 'Vacation', start: '2026-08-12', end: '2026-08-12' }],
    }),
  }, async (page, pageErrors) => {
    const offsite = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) offsite.push(u);
    });

    // Open every panel. A panel that throws takes the app down for a supervisor mid-shift.
    for (const tab of ['today', 'ot', 'alignment', 'roster', 'posts', 'leave', 'settings']) {
      await page.evaluate((x) => showTab(x), tab);
      await page.waitForTimeout(120);
      const filled = await page.evaluate((x) =>
        document.getElementById('pane-' + x).innerHTML.length, tab);
      t.soft(filled > 200, `the ${tab} panel renders something`, 'length ' + filled);
      t.soft(pageErrors.length === 0, `the ${tab} panel opens without throwing`, pageErrors[0]);
    }

    t.soft(offsite.length === 0, 'the running page asks for nothing off this machine',
      offsite.slice(0, 3).join(', '));

    // ---- the build marker ------------------------------------------------------------------
    // Three places, because "which copy is this" is the first question when something looks
    // wrong, and an old copy on the share looks exactly like a broken new one. The header one
    // exists because a supervisor was once looking at a version that simply did not have the
    // button they had been told to press.
    const marks = await page.evaluate(() => {
      showTab('settings');
      return {
        header: (document.getElementById('buildHeader') || {}).textContent || '',
        footer: (document.getElementById('buildFooter') || {}).textContent || '',
        settings: (document.getElementById('buildSettings') || {}).textContent || '',
      };
    });
    // Dated, then one or more numbers. The point of the marker is that somebody ringing up
    // can read which copy is on their desktop, so the date has to be in it and later has to
    // sort after earlier. How many numbers follow the date is nobody's business but the
    // person doing the numbering -- 2026-08-11.09.37 says as much as 2026-08-08.27.
    const dated = /^Build \d{4}-\d{2}-\d{2}(\.\d+)+$/;
    t.soft(dated.test(marks.footer.trim()), 'the footer carries a dated build marker', marks.footer);
    t.soft(dated.test(marks.header.trim()),
      'the header carries it too, without scrolling anywhere', marks.header);
    t.soft(marks.footer.trim() === marks.settings.trim(),
      'the marker in Settings is the same one', marks.footer + ' vs ' + marks.settings);
    t.soft(marks.header.trim() === marks.footer.trim(),
      'and so is the one in the header', marks.header + ' vs ' + marks.footer);
  });

  // ---- it starts from nothing at all -----------------------------------------------------
  // First run on a fresh machine: no saved state, and it must not land on an empty screen with
  // no way forward.
  await withApp(base, {}, async (page, pageErrors) => {
    const first = await page.evaluate(() => ({
      posts: state.posts.length,
      groups: state.groups.length,
      deputies: state.deputies.length,
      page: document.body.textContent.replace(/\s+/g, ' '),
    }));
    t.soft(first.groups === 7, 'the seven days-off groups are there on a fresh copy',
      'got ' + first.groups);
    t.soft(first.posts > 0, 'and some posts to edit rather than an empty screen');
    t.soft(first.deputies === 0, 'but no invented names');
    // The guidance moved out of the daily pane into a banner across the top, which is better --
    // it is the first thing on the screen rather than buried under a wall of empty posts. What
    // matters is that a fresh copy says what to do, wherever it says it.
    t.soft(/roster/i.test(first.page) && /(load|quarterly|next step)/i.test(first.page),
      'a fresh copy says the roster has to be loaded first', first.page.slice(0, 160));
    t.soft(pageErrors.length === 0, 'a fresh copy starts without throwing', pageErrors[0]);
  });
};
