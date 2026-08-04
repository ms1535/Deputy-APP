'use strict';
// Checking in a copy of the app that was built somewhere else.
//
//   node tests/intake.js path/to/their_post_monitor.html
//
// The app is one 3.8MB file, so work from another repo arrives as a whole-file replacement
// rather than a diff. That has now silently reverted shipped work twice -- including two
// data-loss fixes -- because a whole-file replacement built from an older base deletes
// everything that landed in between, and a 3.8MB diff is not something anyone reads.
//
// So this reports what the incoming file would REMOVE before anything else. Then run the
// suite against it:  APP_FILE=their.html node tests/run.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MINE = path.join(ROOT, 'post_monitor.html');

const candidate = process.argv[2];
if (!candidate) {
  console.error('Usage: node tests/intake.js <their_post_monitor.html>');
  process.exit(1);
}
if (!fs.existsSync(candidate)) {
  console.error(`No such file: ${candidate}`);
  process.exit(1);
}

const mine = fs.readFileSync(MINE, 'utf8');
const theirs = fs.readFileSync(candidate, 'utf8');

const collect = (src, re, group = 1) => {
  const out = new Set();
  let m;
  const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = r.exec(src))) out.add(m[group]);
  return out;
};

// The dated form is what AGENTS.md asks for. A bare "Build 114" is worth reporting as its own
// finding: it cannot tell anyone which copy is on the share, and it has turned up before.
const buildOf = (src) => {
  const dated = src.match(/Build\s+(\d{4}-\d{2}-\d{2}\.\d+)/);
  if (dated) return { label: dated[1], n: Number(dated[1].split('.').pop()), dated: true };
  const bare = src.match(/Build\s+(\d+)\b/);
  if (bare) return { label: bare[1], n: Number(bare[1]), dated: false };
  return null;
};

// The things whose disappearance is worth shouting about: anything the rest of the app calls
// by name, and anything the markup hangs behaviour off.
const SHAPES = [
  ['function', /window\.([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?function/],
  ['function', /(?:^|\s)(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/],
  ['element id', /\bid="([A-Za-z0-9_-]+)"/],
  ['storage key', /['"`](jail_[a-z0-9_]+|jak_[a-z0-9_]+)['"`]/],
];

const gather = (src) => {
  const map = new Map();
  SHAPES.forEach(([kind, re]) => {
    collect(src, re).forEach((name) => { if (!map.has(name)) map.set(name, kind); });
  });
  return map;
};

const mineMap = gather(mine);
const theirsMap = gather(theirs);

const missing = [...mineMap.keys()].filter((k) => !theirsMap.has(k));
const added = [...theirsMap.keys()].filter((k) => !mineMap.has(k));

const myBuild = buildOf(mine);
const theirBuild = buildOf(theirs);
const rel = (!myBuild || !theirBuild) ? null
  : (theirBuild.n === myBuild.n ? 'same' : (theirBuild.n > myBuild.n ? 'newer' : 'older'));

console.log('');
console.log(`  mine   ${path.basename(MINE)}   Build ${myBuild ? myBuild.label : '(none found)'}`);
console.log(`  theirs ${path.basename(candidate)}   Build ${theirBuild ? theirBuild.label : '(none found)'}`);
console.log('');

let verdict = 0;

if (theirBuild && !theirBuild.dated) {
  console.log(`  ⚠ Their build marker is "Build ${theirBuild.label}", not the dated form. On its own that`);
  console.log(`    cannot say which copy is the one sitting on the share.`);
  verdict = 1;
}
if (!theirBuild) {
  console.log(`  ⚠ No build marker found in their file at all.`);
  verdict = 1;
}

if (rel === 'older') {
  console.log(`  ⚠ Their build number is OLDER than yours. A whole-file copy built from an older`);
  console.log(`    base deletes everything that landed in between, whether or not that was meant.`);
  verdict = 1;
} else if (rel === 'same') {
  console.log(`  ⚠ Same build number on both. One of you has not bumped it, so there is no way to`);
  console.log(`    tell from the file which is the later work.`);
  verdict = 1;
}

const byKind = (list) => {
  const g = {};
  list.forEach((n) => { const k = (mineMap.get(n) || theirsMap.get(n)); (g[k] = g[k] || []).push(n); });
  return g;
};

if (missing.length) {
  console.log('');
  console.log(`  THIS FILE WOULD REMOVE ${missing.length} THING(S) THAT EXIST IN YOURS:`);
  const g = byKind(missing);
  Object.keys(g).sort().forEach((kind) => {
    console.log(`    ${kind}:`);
    g[kind].sort().forEach((n) => console.log(`      - ${n}`));
  });
  console.log('');
  console.log('    Every one of these is either a deliberate removal or a silent revert.');
  console.log('    Decide which, one at a time, before merging any of it.');
  verdict = 1;
} else {
  console.log('  ✓ Removes nothing that exists in yours.');
}

if (added.length) {
  console.log('');
  console.log(`  It adds ${added.length} thing(s):`);
  const g = byKind(added);
  Object.keys(g).sort().forEach((kind) => {
    console.log(`    ${kind}: ${g[kind].sort().join(', ')}`);
  });
}

console.log('');
console.log('  Next:  APP_FILE=' + path.relative(ROOT, path.resolve(candidate)) + ' node tests/run.js');
console.log('         (copy it into the repo root first -- the test server serves from there)');
console.log('');

process.exit(verdict);
