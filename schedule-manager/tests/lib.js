'use strict';
// Shared plumbing for the regression suite.
//
// The app is one HTML file with no build step, so there is nothing to unit test in isolation --
// everything here drives the real page in a real browser and asserts on what a supervisor would
// actually see. Specs get a fresh browser context each time, so nothing leaks between them
// through localStorage.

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

const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.csv': 'text/csv' };

// Static server over the project root. Port 0 so two agents running the suite at once do not
// collide on a fixed port.
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'schedule_manager.html';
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
    softEq(actual, expected, label) {
      t.soft(actual === expected, label, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    },
  };
  return t;
}

// Opens the app and hands the spec a page. `init` runs before any app script, which is how a
// spec seeds localStorage.
async function withApp(base, opts, fn) {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext(opts.context || {});
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage({ viewport: opts.viewport || { width: 1280, height: 950 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  try {
    // APP_FILE lets the suite be pointed at a candidate copy without touching the working tree.
    await page.goto(base + (opts.file || process.env.APP_FILE || 'schedule_manager.html'), { waitUntil: 'load' });
    if (opts.waitForApp !== false) {
      await page.waitForFunction(() => typeof window.buildDay === 'function', null, { timeout: 15000 });
    }
    return await fn(page, pageErrors);
  } finally {
    await browser.close();
  }
}

// Seeds localStorage with a state built from a plain description, so a spec says what the
// roster is rather than how the app stores it.
//
//   seed({ posts:['E5','Booking'], deputies:[{name:'BAINBRIDGE', group:'M/T', post:'E5'}] })
//
function seed(desc) {
  return `(${function (d) {
    const uid = (p) => p + '_' + Math.random().toString(36).slice(2, 9);
    const GROUP_DAYS = {
      'M/T': [1, 2], 'T/W': [2, 3], 'W/R': [3, 4], 'R/F': [4, 5],
      'F/S': [5, 6], 'S/S': [6, 0], 'S/M': [0, 1],
    };
    const groups = Object.keys(GROUP_DAYS).map((name, i) => ({
      id: 'grp_' + name.replace('/', ''), name, off: GROUP_DAYS[name].slice(),
      slots: d.slots || 16, order: i,
    }));
    const shifts = (d.shifts || ['Day shift']).map((name, i) => ({ id: 'sh_' + (i + 1), name, order: i + 1 }));
    const posts = (d.posts || []).map((p) => {
      const spec = typeof p === 'string' ? { name: p } : p;
      const min = {};
      shifts.forEach((s) => { min[s.id] = spec.min === undefined ? 1 : spec.min; });
      return { id: 'po_' + spec.name.replace(/\W/g, ''), name: spec.name, area: '',
               certs: spec.certs || [], highStress: !!spec.highStress, min };
    });
    const postId = (n) => (posts.find((p) => p.name === n) || {}).id || '';
    const deputies = (d.deputies || []).map((x, i) => ({
      id: 'dep_' + (x.id || i), name: x.name, badge: '', rank: 'Deputy',
      shiftId: shifts[x.shift || 0].id,
      groupId: x.group ? ('grp_' + x.group.replace('/', '')) : '',
      slot: x.slot || i + 1, supervisor: !!x.supervisor,
      standingPostId: x.post ? postId(x.post) : '',
      certs: x.certs || [], certified: !!x.certified,
      masterControlTrained: !!x.masterControlTrained,
      overtimeOnly: !!x.overtimeOnly, company: x.company || '',
      active: x.active !== false, note: '',
    }));
    const depId = (n) => (deputies.find((y) => y.name === n) || {}).id || '';
    const leave = (d.leave || []).map((l, i) => ({
      id: 'lv_' + i, deputyId: depId(l.name), type: l.type || 'Vacation',
      start: l.start, end: l.end || l.start,
      hours: l.hours === undefined ? 8 : l.hours, note: '', source: 'test',
    }));
    const days = {};
    Object.keys(d.days || {}).forEach((date) => {
      const rec = { moves: {}, minOverrides: {}, note: '' };
      Object.keys(d.days[date].moves || {}).forEach((name) => {
        const v = d.days[date].moves[name];
        rec.moves[depId(name)] = (v === 'OFF') ? 'OFF' : postId(v);
      });
      Object.keys(d.days[date].minOverrides || {}).forEach((n) => {
        rec.minOverrides[postId(n)] = d.days[date].minOverrides[n];
      });
      days[date] = rec;
    });
    const otLog = (d.otLog || []).map((o, i) => ({
      id: 'ot_' + i, date: o.date, shiftId: shifts[o.shift || 0].id,
      deputyId: depId(o.name), postId: postId(o.post),
      result: o.result || 'accepted', at: o.at || (o.date + 'T12:00:00.000Z'),
    }));
    localStorage.setItem('sm_state', JSON.stringify({
      // The catalog versions mark the one-time migrations as already done. Without them a
      // seeded roster gets the whole default post list bolted on, and every spec that counts
      // gaps counts the defaults too.
      build: 'seed', quarter: d.quarter || '', postCatalogVersion: 1, shiftCatalogVersion: 1,
      shifts, groups,
      certs: d.certs || ['Hospital Watch', 'Transport', 'Booking', 'Master Control', 'FTO', 'CIT'],
      posts, deputies, leave, days, otLog,
    }));
  }})(${JSON.stringify(desc)})`;
}

// Reads the app's own view of a day, which is what every screen renders from.
const dayOf = (page, date, shiftIndex) => page.evaluate(([d, i]) => {
  const sh = state.shifts[i || 0].id;
  const day = buildDay(d, sh);
  return {
    working: day.working.map((x) => ({ name: x.dep.name, post: x.postId ? postName(x.postId) : null,
                                       moved: !!x.moved, ot: !!x.ot, calledIn: !!x.calledIn })),
    rdo: day.offDuty.map((x) => x.dep.name),
    leave: day.onLeave.map((x) => ({ name: x.dep.name, type: x.leave.type })),
    byPost: day.byPost.map((b) => ({ name: b.post.name, filled: b.filled, required: b.required,
                                     gap: b.gap, away: b.away })),
    gaps: day.gaps.map((g) => g.post.name),
    conflicts: day.conflicts,
    unassigned: day.unassigned.map((x) => x.dep.name),
  };
}, [date, shiftIndex]);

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

module.exports = { serve, withApp, makeT, Failure, seed, dayOf, autoAnswer, ROOT };
