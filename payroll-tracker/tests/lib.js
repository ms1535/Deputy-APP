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
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'payroll_tracker.html';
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
    await page.goto(base + (opts.file || process.env.APP_FILE || 'payroll_tracker.html'), { waitUntil: 'load' });
    if (opts.waitForApp !== false) {
      await page.waitForFunction(() => typeof window.buildPeriod === 'function', null, { timeout: 15000 });
    }
    return await fn(page, pageErrors);
  } finally {
    await browser.close();
  }
}

// Seeds localStorage from a plain description, so a spec says what the pay looks like rather
// than how the app stores it. Anything left out keeps the app's own default, which is the point:
// a spec about overtime should not have to know what the healthcare deduction is.
//
//   seed({ baseRate:53.78, daysOffGroup:'S/S', days:{ '2026-08-03':[{code:'OT1.5',hours:4}] } })
//
function seed(desc) {
  return `(${function (d) {
    const days = {};
    Object.keys(d.days || {}).forEach((iso) => { days[iso] = { entries: d.days[iso], note: '' }; });
    localStorage.setItem('jak_payroll_state', JSON.stringify({
      person: { name: d.name || 'TEST DEPUTY', empNo: '00000', department: '', hireDate: d.hireDate || '' },
      pay: {
        baseRate: d.baseRate === undefined ? 53.78 : d.baseRate,
        regularRate: d.regularRate === undefined ? 54.12 : d.regularRate,
        anchorPeriodEnd: d.anchorPeriodEnd || '2026-08-09',
        adviceLagDays: 12, periodsPerYear: 26,
        hoursPerDay: d.hoursPerDay === undefined ? 8 : d.hoursPerDay,
        daysOffGroup: d.daysOffGroup === undefined ? 'S/S' : d.daysOffGroup,
      },
      federal: Object.assign({ status: 'single', multipleJobs: false, dependentsCredit: 2000,
                               otherIncome: 0, deductionsW4: 0, extra: 0 }, d.federal || {}),
      ohio: Object.assign({ exemptions: 1, extra: 0, exemptionAnnual: 520 }, d.ohio || {}),
      contract: d.contract || undefined,
      deductions: d.deductions || undefined,
      days,
      opening: Object.assign({ asOfPeriodEnd: '', vacation: 0, sick: 0, personal: 0, comp: 0 }, d.opening || {}),
      stubs: d.stubs || [],
      ui: { periodEnd: d.periodEnd || '' },
    }));
  }})(${JSON.stringify(desc)})`;
}

// The app's own view of a fortnight and the check that comes off it.
const checkFor = (page, periodEnd) => page.evaluate((pe) => {
  const p = buildPeriod(pe);
  const c = computeCheck(p);
  return {
    start: p.start, end: p.end, adviceDate: p.adviceDate,
    totalHours: p.totalHours, hoursWorked: p.hoursWorked, otHours: p.otHours,
    gross: c.bases.gross, taxable: c.bases.fedTaxable, net: c.netCents, dedTotal: c.dedTotal,
    lines: p.lines.map((l) => ({ code: l.code, hours: l.hours, cents: l.cents, perHour: l.perHour })),
    deds: c.lines.map((l) => ({ code: l.code, employee: l.employee, employer: l.employer })),
  };
}, periodEnd);

const dedCents = (chk, code) => (chk.deds.find((d) => d.code === code) || {}).employee;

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

module.exports = { serve, withApp, makeT, Failure, seed, checkFor, dedCents, autoAnswer, ROOT };
