'use strict';
// The rule the whole file exists under: it runs with the network unplugged.
//
// One computer, a locked-down browser, no CDN and no build step. A single external <script>,
// <link>, webfont URL or fetch turns the app into a blank page on the machine it is meant to
// run on -- and it will look fine on the machine it was written on, which is what makes it
// worth a spec rather than a code review.
//
// It matters more here than in most places, because the thing being read is a PDF. Reaching for
// a PDF library is the obvious move and it is the one move that cannot be made.
//
// Also here: every screen opens without throwing, and the dated build marker is present.

const fs = require('fs');
const path = require('path');
const { withApp, seed, ROOT } = require('../lib');

exports.name = 'no external requests, every screen opens, the build marker is dated';

exports.run = async (base, t) => {
  const appFile = process.env.APP_FILE || 'payroll_tracker.html';
  const src = fs.readFileSync(path.join(ROOT, appFile), 'utf8');

  // ---- read the file itself --------------------------------------------------------------
  const externalSrc = /<(?:script|img|iframe)[^>]+src\s*=\s*["']?(?:https?:)?\/\//i.exec(src);
  t.soft(!externalSrc, 'no element loads from another host', externalSrc && externalSrc[0]);

  const externalLink = /<link[^>]+href\s*=\s*["']?(?:https?:)?\/\//i.exec(src);
  t.soft(!externalLink, 'no stylesheet or font is linked from another host', externalLink && externalLink[0]);

  const urlImport = /@import\s+url\(\s*["']?https?:/i.exec(src);
  t.soft(!urlImport, 'no stylesheet imports from a URL', urlImport && urlImport[0]);

  // new Response() over a blob is how the PDF reader gets its own inflated bytes back. That
  // never leaves the page, and it is the only reason anything resembling fetch is in here.
  const callsOut = /\b(?:fetch\s*\(|XMLHttpRequest|new\s+WebSocket|navigator\.sendBeacon|import\s*\()/.exec(src);
  t.soft(!callsOut, 'nothing calls out over the network', callsOut && callsOut[0]);

  /* No function declared twice. JavaScript takes the last one and says nothing, so a botched
     merge can leave two copies of a helper in the file and every test still passes -- until the
     day somebody edits the first one and cannot work out why their change does nothing. */
  const declared = {};
  (src.match(/^(?:async )?function [A-Za-z_$][\w$]*\s*\(/gm) || []).forEach((line) => {
    const name = line.replace(/^(?:async )?function\s+/, '').replace(/\s*\($/, '');
    declared[name] = (declared[name] || 0) + 1;
  });
  const twice = Object.keys(declared).filter((n) => declared[n] > 1);
  t.soft(twice.length === 0, 'no function is declared twice in the file', twice.join(', '));

  // The marker has to carry its date. "Build 12" on its own cannot tell anyone which copy is
  // on the share, and that is the first question when somebody rings up about the app.
  const marker = /const BUILD = 'Build (\d{4}-\d{2}-\d{2}\.\d+)'/.exec(src);
  t.soft(!!marker, 'the build marker is there and dated', marker ? marker[1] : 'not found');

  // The guide is the sheet that lives by the computer. If it claims a different build from the
  // app somebody is reading instructions for a version they are not running, and there is no way
  // for them to tell.
  const guidePath = path.join(ROOT, 'payroll_tracker_guide.html');
  if (fs.existsSync(guidePath)) {
    const guide = fs.readFileSync(guidePath, 'utf8');
    const gm = /Build (\d{4}-\d{2}-\d{2}\.\d+)/.exec(guide);
    t.soft(!!gm, 'the guide carries a build marker too', gm ? gm[1] : 'not found');
    t.soft(marker && gm && marker[1] === gm[1],
      'the app and the guide agree on which build this is',
      'app says ' + (marker && marker[1]) + ', guide says ' + (gm && gm[1]));
  } else {
    t.soft(false, 'the printed guide is there', 'payroll_tracker_guide.html is missing');
  }

  // ---- and watch the page while it runs --------------------------------------------------
  await withApp(base, {
    init: seed({
      daysOffGroup: 'S/S', hireDate: '2011-09-15',
      opening: { asOfPeriodEnd: '2026-08-09', vacation: 216.368, sick: 323.15, personal: 24, comp: 20.75 },
      periodEnd: '2026-08-23',
    }),
  }, async (page, pageErrors) => {
    const requests = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) requests.push(u);
    });

    for (const tab of ['period', 'check', 'leave', 'stubs', 'setup']) {
      await page.evaluate((name) => showTab(name), tab);
      const shown = await page.evaluate((name) => {
        const pane = document.getElementById('pane-' + name);
        return { hidden: pane.hidden, len: pane.innerHTML.length };
      }, tab);
      t.soft(!shown.hidden, 'the ' + tab + ' screen opens');
      t.soft(shown.len > 200, 'and has something on it', tab + ' rendered ' + shown.len + ' characters');
      t.soft(pageErrors.length === 0, 'nothing threw opening ' + tab, pageErrors[0]);
    }

    const tag = await page.evaluate(() => document.getElementById('buildTag').textContent);
    t.soft(/^Build \d{4}-\d{2}-\d{2}\.\d+$/.test(tag), 'the build marker is on the screen too', tag);

    t.softEq(requests.length, 0, 'the page asked for nothing from anywhere else', requests.join(', '));
  });
};
