'use strict';
// Builds a pay advice PDF laid out the way the county's are, for the reader spec to chew on.
//
// A real advice is not committed here and should not be. It carries a home address, a bank
// routing number and a year of somebody's earnings, and a test fixture ends up on every machine
// that ever clones this repo. So this writes one with the same geometry and made-up money:
// the same column positions, the same three-and-four-character text runs, the same Flate
// streams. If the reader can read this it can read the real thing -- the layout is what it
// reads, not the numbers.
//
//   node tests/fixtures/make-advice.js            rewrite advice.pdf

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Right-hand edges of the money columns, laid out the way the real form does it: the label
// columns left-aligned, the figures right-aligned under a heading that shares their right edge.
// That is what makes the reader's midpoint matching worth testing rather than assumed.
//
// Spread across a wider page than a real advice on purpose. Every column has to clear its
// neighbour by more than the 4pt the reader treats as one cell -- on a letter-width page these
// figures touch, and then the fixture is testing the reader's ability to unpick a collision
// that the real form never produces.
const COL = {
  earn: 21.6, rate: 190, hours: 250, earnCur: 330, earnYtd: 415,
  ded: 440, dedCur: 620, dedYtd: 700, emplr: 790, emplrYtd: 870,
};

const ops = [];
let Y = 0;
const at = (y) => { Y = y; };

// Money and hours sit right-aligned on the form, labels left-aligned. Each is emitted in runs
// of three characters, which is what the county's generator does and what makes the reader's
// run-joining worth testing.
function put(x, text, align) {
  const s = String(text);
  let cur = align === 'right' ? x - s.length * 5.7 : x;
  for (let i = 0; i < s.length; i += 3) {
    const run = s.slice(i, i + 3);
    ops.push('1 0 0 1 ' + cur.toFixed(1) + ' ' + Y.toFixed(1) + ' Tm ('
      + run.replace(/([()\\])/g, '\\$1') + ') Tj');
    cur += run.length * 5.7;
  }
}

// ---- the bands ---------------------------------------------------------------------------
at(764.5); put(22.3, 'Franklin County, Ohio'); put(503.1, 'AdviceAmount: $1,111.11');

at(746.9);
put(21.6, 'EMP NO'); put(93.1, 'EMPLOYEENAME'); put(239.9, 'DEPARTMENT');
put(396.9, 'ADVICEDATE'); put(466.9, 'PERIODENDING'); put(551.5, 'ADVICENO');

at(728.9);
put(21.6, '99999'); put(91.8, 'PAT Q TESTCASE'); put(227.2, 'SHERIFF OSL (9601)');
put(403.1, '05/29/2026'); put(477.4, '05/17/2026'); put(563.0, '4400001');

at(705.0);
put(21.6, 'EARNINGS'); put(COL.rate, 'RATE', 'right'); put(COL.hours, 'DAYS/HRS', 'right');
put(COL.earnCur, 'CURRENT', 'right'); put(COL.earnYtd, 'YTD', 'right');
put(COL.ded, 'DEDUCTIONS'); put(COL.dedCur, 'CURRENT', 'right'); put(COL.dedYtd, 'YTD', 'right');
put(COL.emplr, 'EMPLR', 'right'); put(COL.emplrYtd, 'EMPLR YTD', 'right');

const earnings = [
  ['REG WAGES', '$50.00', '80.00', '$4,000.00', '$40,000.00'],
  ['HOLWK1.5',  '$75.00', '8.00',  '$600.00',   '$1,200.00'],
  ['VAC WAGES', '$0.00',  '0.00',  '$0.00',     '$800.00'],
];
// A one-word row is the band heading the real form prints -- Tax, Benefit, Other.
const deductions = [
  ['Tax'],
  ['MEDICARE TX', '$60.00',  '$600.00',   '$60.00',  '$600.00'],
  ['FED TAX',     '$400.00', '$4,000.00', '$0.00',   '$0.00'],
  ['STATE TX',    '$120.00', '$1,200.00', '$0.00',   '$0.00'],
  ['Benefit'],
  ['HEALTHCARE',  '$200.00', '$2,000.00', '$0.00',   '$0.00'],
  ['PERS STNDRD', '$460.00', '$4,600.00', '$644.00', '$6,440.00'],
  ['Other'],
  ['UNION DUES',  '$15.00',  '$150.00',   '$0.00',   '$0.00'],
];

let y = 689.9;
for (let i = 0; i < Math.max(earnings.length, deductions.length); i++) {
  at(y);
  const e = earnings[i];
  if (e) {
    put(COL.earn, e[0]); put(COL.rate, e[1], 'right'); put(COL.hours, e[2], 'right');
    put(COL.earnCur, e[3], 'right'); put(COL.earnYtd, e[4], 'right');
  }
  const d = deductions[i];
  if (d) {
    put(COL.ded, d[0]);
    if (d.length > 1) {
      put(COL.dedCur, d[1], 'right'); put(COL.dedYtd, d[2], 'right');
      put(COL.emplr, d[3], 'right'); put(COL.emplrYtd, d[4], 'right');
    }
  }
  y -= 10.8;
}

at(y);
put(COL.earn, 'TOTAL'); put(COL.hours, '88.00', 'right');
put(COL.earnCur, '$4,600.00', 'right'); put(COL.earnYtd, '$42,000.00', 'right');
put(COL.ded, 'TOTAL'); put(COL.dedCur, '$1,255.00', 'right'); put(COL.dedYtd, '$12,550.00', 'right');
put(COL.emplr, '$704.00', 'right'); put(COL.emplrYtd, '$7,040.00', 'right');

at(451.5); put(21.6, 'DEPOSITS');

at(380.5);
put(21.6, 'LEAVE'); put(120, 'BEGINNING'); put(180, 'EARNED'); put(240, 'USED'); put(300, 'BALANCE');
const LEAVE_STEP = 60;
const leave = [
  ['VAC LEAVE',  '0.0000 4.6000 8.0000 120.5000 50.0000 16.0000'],
  ['SICK LEAVE', '0.0000 4.6000 0.0000 300.2500 40.0000 8.0000'],
  ['PRSL LEAVE', '0.0000 0.0000 0.0000 24.0000 0.0000 8.0000'],
  ['COMP TIME',  '0.0000 0.0000 0.0000 12.7500 6.0000 0.0000'],
];
leave.forEach((lv, i) => {
  at(369.7 - i * 10.8);
  put(21.6, lv[0]);
  let x = 120;
  for (const n of lv[1].split(' ')) { put(x, n); x += LEAVE_STEP; }
});

at(311.1); put(21.6, 'Taxable Pay'); put(120, '$3,880.00'); put(220, '$38,800.00');
at(300.4); put(21.6, 'Gross Pay');   put(120, '$4,600.00'); put(220, '$42,000.00');
at(289.7); put(21.6, 'Deductions');  put(120, '$1,255.00'); put(220, '$12,550.00');
at(278.7); put(21.6, 'Net Pay');     put(120, '$1,111.11'); put(220, '$29,450.00');

// ---- wrap it in a PDF ----------------------------------------------------------------------
const NL = String.fromCharCode(10);
const content = 'BT /F1 9 Tf' + NL + ops.join(NL) + NL + 'ET' + NL;
const zipped = zlib.deflateSync(Buffer.from(content, 'latin1'));

const bodies = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 792] /Contents 4 0 R '
    + '/Resources << /Font << /F1 5 0 R >> >> >>',
  null,                                                     // object 4 is the content stream
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
];

const parts = [Buffer.from('%PDF-1.4' + NL, 'latin1')];
const len = () => parts.reduce((n, b) => n + b.length, 0);
const offsets = [];
bodies.forEach((body, i) => {
  offsets.push(len());
  if (body === null) {
    parts.push(Buffer.from('4 0 obj' + NL + '<< /Length ' + zipped.length
      + ' /Filter /FlateDecode >>' + NL + 'stream' + NL, 'latin1'));
    parts.push(zipped);
    parts.push(Buffer.from(NL + 'endstream' + NL + 'endobj' + NL, 'latin1'));
  } else {
    parts.push(Buffer.from((i + 1) + ' 0 obj' + NL + body + NL + 'endobj' + NL, 'latin1'));
  }
});

const startxref = len();
let xref = 'xref' + NL + '0 ' + (bodies.length + 1) + NL + '0000000000 65535 f ' + NL;
for (const o of offsets) xref += String(o).padStart(10, '0') + ' 00000 n ' + NL;
xref += 'trailer' + NL + '<< /Size ' + (bodies.length + 1) + ' /Root 1 0 R >>' + NL
  + 'startxref' + NL + startxref + NL + '%%EOF' + NL;
parts.push(Buffer.from(xref, 'latin1'));

const out = path.join(__dirname, 'advice.pdf');
fs.writeFileSync(out, Buffer.concat(parts));
console.log('wrote ' + out + ' (' + fs.statSync(out).size + ' bytes)');
