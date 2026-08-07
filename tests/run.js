'use strict';
// Runs every spec in tests/specs. Exits non-zero if any of them fail.
//
//   node tests/run.js              all specs
//   node tests/run.js restore      only specs whose name contains "restore"

const fs = require('fs');
const path = require('path');
const { serve, makeT, Failure } = require('./lib');

const SPEC_DIR = path.join(__dirname, 'specs');

// No spec here takes a minute. One that runs longer is not slow, it is stuck -- the usual
// cause being a stubbed appConfirm that answers a question the app has since reworded, so a
// loop never gets its way out. Left alone that hangs the whole run and reports nothing, which
// is worse than a failure: a failure names the check. This turns it back into one.
const SPEC_TIMEOUT_MS = 120000;
const withTimeout = (p, label) => {
  let timer;
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise((_, rej) => {
      timer = setTimeout(() => rej(new Error(
        `spec timed out after ${SPEC_TIMEOUT_MS / 1000}s -- probably a prompt nothing answers ` +
        `(a stub matching on wording the app no longer uses)`)), SPEC_TIMEOUT_MS);
    }),
  ]);
};

(async () => {
  const filter = process.argv[2];
  const specs = fs.readdirSync(SPEC_DIR)
    .filter((f) => f.endsWith('.spec.js'))
    .filter((f) => !filter || f.includes(filter))
    .sort()
    .map((f) => ({ file: f, mod: require(path.join(SPEC_DIR, f)) }));

  if (!specs.length) { console.error('No specs matched.'); process.exit(1); }

  const { server, base } = await serve();
  let failed = 0, softFailed = 0, checks = 0;
  const started = Date.now();

  for (const { file, mod } of specs) {
    const t = makeT();
    const label = mod.name || file.replace('.spec.js', '');
    let err = null;
    try {
      await withTimeout(mod.run(base, t), label);
    } catch (e) {
      err = e;
    }
    const softBad = t.checks.filter((c) => c.soft && !c.pass);
    checks += t.checks.length;
    softFailed += softBad.length;
    const bad = err || softBad.length;
    if (bad) failed++;

    console.log(`${bad ? 'FAIL' : 'ok  '}  ${label}  (${t.checks.filter((c) => c.pass).length}/${t.checks.length})`);
    softBad.forEach((c) => console.log(`        - ${c.label}${c.detail ? ' -- ' + c.detail : ''}`));
    if (err) {
      console.log(`        - ${err instanceof Failure ? err.message : (err.stack || err.message)}`);
    }
  }

  server.close();
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log('');
  console.log(`${specs.length - failed}/${specs.length} specs passed, ${checks} checks, ${secs}s`);
  if (failed) {
    console.log('');
    console.log('A failure here means behaviour a deputy depends on has changed. If the change was');
    console.log('deliberate, update the spec in the same commit and say so in the message.');
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
