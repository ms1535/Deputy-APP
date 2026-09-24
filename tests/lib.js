'use strict';
// Shared plumbing for the regression suite.
//
// The app is one 3.8MB HTML file with no build step, so there is nothing to unit test in
// isolation -- everything here drives the real page in a real browser and asserts on what a
// deputy would actually see. Specs get a fresh browser context each time, so nothing leaks
// between them through localStorage.

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// Playwright lives in different places depending on who is running this. Try the ways that
// work rather than pinning one path.
function loadPlaywright() {
  const tries = [
    'playwright',
    '/opt/node22/lib/node_modules/playwright',
    path.join(ROOT, 'node_modules/playwright'),
  ];
  for (const t of tries) {
    try { return require(t); } catch (e) { /* next */ }
  }
  throw new Error(
    'Playwright not found. Install it (npm i -D playwright) or set NODE_PATH to a copy that has it.');
}

const { chromium } = loadPlaywright();

const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };

// Static server over the repo root. Port 0 so two agents running the suite at once don't
// collide on a fixed port.
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'post_monitor.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` }));
  });
}

class Failure extends Error {}

function makeT() {
  const checks = [];
  const t = {
    checks,
    ok(cond, label, detail) {
      checks.push({ pass: !!cond, label, detail });
      if (!cond) throw new Failure(`${label}${detail ? ' -- ' + detail : ''}`);
    },
    // Records a failure but keeps going, so one spec can report several problems at once.
    soft(cond, label, detail) {
      checks.push({ pass: !!cond, label, detail, soft: true });
    },
    eq(actual, expected, label) {
      t.ok(actual === expected, label, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    },
  };
  return t;
}

// Opens the app and hands the spec a page. `init` runs before any app script, which is how
// a spec seeds localStorage. `context` is passed to newContext (reducedMotion, viewport...).
async function withApp(base, opts, fn) {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  // Viewport belongs to the CONTEXT, not to newPage -- Playwright ignores it there. It was
  // passed to newPage for a long time, so every spec that asked for a post-sized window was
  // quietly measured at the default instead, and two checks written to prove a button fitted
  // on a small screen were proving nothing.
  const ctx = await browser.newContext(Object.assign(
    { viewport: opts.viewport || { width: 1280, height: 950 } }, opts.context || {}));
  // Every print now asks "Did the ... print?" before it goes on the record (spec 65). A spec
  // about something else answers it the way a deputy whose print came out would. Spec 65 sets
  // askPrinted to see the question itself.
  if (!opts.askPrinted) await ctx.addInitScript(ANSWER_PRINTED);
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  try {
    // APP_FILE lets the suite be pointed at a candidate copy -- e.g. a version somebody else
    // edited -- without touching the working tree: APP_FILE=other.html node tests/run.js
    await page.goto(base + (opts.file || process.env.APP_FILE || 'post_monitor.html'), { waitUntil: 'load' });
    if (opts.waitForApp !== false) {
      await page.waitForFunction(() => typeof window.toggleAccordion === 'function', null, { timeout: 15000 });
    }
    return await fn(page, pageErrors);
  } finally {
    await browser.close();
  }
}

// Clicks whichever modal button the spec asks for, forever, so a spec never hangs on a
// confirm it did not expect. 'ok' is the rightmost button, 'cancel' the leftmost.
const autoAnswer = (which) => `
  setInterval(() => {
    const ov = document.getElementById('modalOverlay');
    if (!ov || !ov.classList.contains('open')) return;
    const bs = document.getElementById('modalActions').querySelectorAll('button');
    if (!bs.length) return;
    (${which === 'ok' ? 'bs[bs.length - 1]' : 'bs[0]'}).click();
  }, 40);
`;

// Wraps the app's appConfirm -- and any stub a spec puts in its place -- so the print question
// is answered yes and everything else is left alone.
const ANSWER_PRINTED = `
  setInterval(() => {
    if (typeof appConfirm !== 'function' || appConfirm.__answersPrinted) return;
    const inner = appConfirm;
    const wrapped = function (m) {
      if (/^Did the .+ print\\?$/.test(String(m))) return Promise.resolve(true);
      return inner.apply(this, arguments);
    };
    wrapped.__answersPrinted = true;
    appConfirm = wrapped;
  }, 20);
`;

// Presses I HAVE IT ON whenever the body camera stop is up -- which is what the deputy does
// between getting up and sitting down. For specs that walk rounds with the round button and
// are about something else; spec 56 is the one that checks the stop itself.
const answerBodyCam = `
  setInterval(() => {
    const s = document.getElementById('bodyCamStop');
    if (s && s.classList.contains('open')) document.getElementById('bodyCamStopBtn').click();
  }, 40);
`;

// A stand-in for the unit's folder on the share, with the three subfolders the app looks for.
// Returned handles remember what was written, so a spec can assert where a file landed.
const FAKE_SHARE = () => {
  const mk = (name) => {
    const files = {}, dirs = {};
    return {
      name, kind: 'directory', __files: files, __dirs: dirs,
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      entries: async function* () { for (const k of Object.keys(dirs)) yield [k, dirs[k]]; },
      getDirectoryHandle: async (n, o) => {
        const hit = Object.keys(dirs).find((x) => x.toLowerCase() === String(n).toLowerCase());
        if (hit) return dirs[hit];
        if (o && o.create) { dirs[n] = mk(n); return dirs[n]; }
        const e = new Error('not found'); e.name = 'NotFoundError'; throw e;
      },
      getFileHandle: async (n, o) => {
        if (!(n in files) && !(o && o.create)) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; }
        return {
          name: n,
          getFile: async () => ({ text: async () => files[n] || '', arrayBuffer: async () => new ArrayBuffer(0) }),
          createWritable: async () => ({ write: async () => { files[n] = 'written'; }, close: async () => {} }),
        };
      },
    };
  };
  const root = mk('Deputy APP');
  root.__dirs['Post Monitor Forms for the app'] = mk('Post Monitor Forms for the app');
  root.__dirs['Completed Forms'] = mk('Completed Forms');
  root.__dirs['Post Monitor Backup-Handoff Folder'] = mk('Post Monitor Backup-Handoff Folder');
  window.__share = root;
  window.showDirectoryPicker = async () => root;
};

// Points the app at the fake share without going through the picker.
async function linkFakeShare(page) {
  await page.evaluate(async () => {
    handoffDirHandle = window.__share;
    await resolveUnitSubfolders();
  });
}

module.exports = { serve, withApp, makeT, Failure, autoAnswer, answerBodyCam, FAKE_SHARE, linkFakeShare, ROOT };
