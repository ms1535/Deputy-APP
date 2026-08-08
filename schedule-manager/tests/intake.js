'use strict';
/* Checking a copy of the app that was built somewhere else.
 *
 *   node tests/intake.js path/to/their_schedule_manager.html
 *
 * Work on this app arrives as a whole file rather than a branch, because whoever built it was
 * working from a copy on a desktop. A diff of a 130KB single-file app is not something anybody
 * reads, so nobody reads it, and a file built from an older base silently deletes everything
 * that landed in between.
 *
 * That has already happened once. Build .8 arrived built on a base from before the leave-book
 * work: it took out the month rollover, the hours in the leave codes, the mark-off section, the
 * name classification and the header build marker -- while adding a real post list, the
 * certification flags and an overtime pool that were all worth keeping. Nothing about the file
 * said which parts were which.
 *
 * So this reports what the incoming file would REMOVE. Each of those is either a deliberate
 * removal or a silent revert, and they have to be told apart one at a time.
 *
 * Then run the suite against the file itself:
 *   cp their_file.html ./candidate.html && APP_FILE=candidate.html node tests/run.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OURS = process.env.APP_FILE || path.join(ROOT, 'schedule_manager.html');

const theirs = process.argv[2];
if (!theirs) {
  console.error('usage: node tests/intake.js path/to/their_schedule_manager.html');
  process.exit(2);
}

const collect = (src, re, group) => {
  const out = new Set();
  let m;
  while ((m = re.exec(src))) out.add(m[group || 1]);
  return out;
};

function scan(file) {
  const src = fs.readFileSync(file, 'utf8');
  return {
    file,
    bytes: src.length,
    build: (/Build \d{4}-\d{2}-\d{2}\.\d+/.exec(src) || ['(no build marker)'])[0],
    // Named functions and the arrow-function helpers assigned to a const.
    fns: new Set([
      ...collect(src, /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g),
      ...collect(src, /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(|function|async)/g),
    ]),
    ids: new Set([
      ...collect(src, /\bid=["']([\w-]+)["']/g),
      ...collect(src, /getElementById\(['"]([\w-]+)['"]\)/g),
    ]),
    keys: collect(src, /localStorage\.(?:getItem|setItem|removeItem)\(\s*['"]([^'"]+)['"]/g),
  };
}

const a = scan(OURS);
const b = scan(theirs);

const missing = (x, y) => [...x].filter((v) => !y.has(v)).sort();

function report(label, list, note) {
  if (!list.length) return;
  console.log('');
  console.log(label + ' (' + list.length + ')');
  if (note) console.log('  ' + note);
  list.forEach((v) => console.log('   - ' + v));
}

console.log('here    : ' + a.build + '  ' + a.bytes + ' bytes  ' + path.basename(a.file));
console.log('incoming: ' + b.build + '  ' + b.bytes + ' bytes  ' + path.basename(b.file));

const goneFns = missing(a.fns, b.fns);
const goneIds = missing(a.ids, b.ids);
const goneKeys = missing(a.keys, b.keys);

report('REMOVED functions', goneFns,
  'Each is a deliberate removal or a silent revert. Tell them apart one at a time.');
report('REMOVED element ids', goneIds);
report('REMOVED storage keys', goneKeys,
  'A storage key that disappears takes the data behind it with it.');

report('ADDED functions', missing(b.fns, a.fns), 'These are the parts worth taking.');
report('ADDED element ids', missing(b.ids, a.ids));

const total = goneFns.length + goneIds.length + goneKeys.length;
console.log('');
if (total) {
  console.log('*** ' + total + ' things exist here and not there. ***');
  console.log('Take the parts that are good. Do not take the file.');
} else {
  console.log('Nothing here is missing there.');
}
console.log('');
console.log('Now run the suite against it:');
console.log('  cp ' + theirs + ' ./candidate.html && APP_FILE=candidate.html node tests/run.js');

process.exit(total ? 1 : 0);
