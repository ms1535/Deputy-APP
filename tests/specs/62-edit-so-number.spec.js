'use strict';
// "Yes" -- to an edit-SO-number option on the roster row.
//
// A roster imported without numbers ("IMPORTED") or a man added without one ("N/A") had no way
// to get one afterwards, and everything that tells two men apart was left guessing from the
// name (spec 61). The SO number on each row is now a button: ADD when there is none, tap to
// correct when there is. Everything that points at him follows the new number.

const { withApp } = require('../lib');

const INIT = `localStorage.setItem('jail_inventory_done','skip');
  localStorage.setItem('jail_bodycam_reminder','off');
  localStorage.setItem('jail_universal_roster', JSON.stringify([
    { id: 'IMPORTED', cell: '1A', name: 'SMITH, JOHN', tags: [] },
    { id: '0441001', cell: '1B', name: 'ALPHA, ANDREW', tags: [] },
    { id: 'IMPORTED', cell: '2B', name: 'JONES, BOB', tags: [] },
    { id: 'IMPORTED', cell: '3C', name: 'SMITH, JOHN', tags: [] }]));`;

exports.name = 'adding or correcting an SO number from the roster row';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const r = await page.evaluate(async () => {
      const said = [];
      const answers = [];
      appPrompt = async (m) => { said.push(m); return answers.shift(); };
      appAlert = async (m) => { said.push('alert: ' + m); };
      appConfirm = async (m) => { said.push('confirm: ' + m); return answers.shift(); };
      const by = (name, cell) => currentRoster.find((x) => x.name === name && x.cell === cell);
      const idx = (x) => currentRoster.indexOf(x);
      const out = {};
      filterRoster();
      out.button = document.getElementById('rosterList').innerHTML.includes('none &mdash; ADD')
        || /none — ADD/.test(document.getElementById('rosterList').textContent);

      // Things that point at SMITH in 3C before he has a number.
      const c = by('SMITH, JOHN', '3C');
      linkKeepSeparate(by('JONES, BOB', '2B'), c);
      c.tags.push('DIET'); c.dietType = 'LOW SODIUM'; rememberInmateTags(c);
      activeEscorts.push({ id: 77, name: c.name, cell: c.cell, so: '', destination: 'Court', timeOutMs: Date.now() - 600000 });
      movementLog.push({ timeIn: '', timeOut: '1200', outMs: Date.now() - 600000, destination: 'Court', name: c.name, cell: c.cell, so: '', escortId: 77 });
      haircutsLoaded = true; haircutList.push({ key: 'hx', id: 'IMPORTED', name: c.name, cell: c.cell, addedAt: Date.now() });

      // Not digits.
      answers.push('ABC');
      await editSOAt(idx(c));
      out.notDigits = realSoOf(c) === '' && said.some((x) => /digits only/.test(x));
      // Somebody else's number.
      answers.push('0441001');
      await editSOAt(idx(c));
      out.clash = realSoOf(c) === '' && said.some((x) => /already on the roster for ALPHA, ANDREW/.test(x));
      // Added.
      answers.push('0443608');
      await editSOAt(idx(c));
      const jones = by('JONES, BOB', '2B');
      out.added = {
        id: c.id,
        ks: jones.ksWith[0].id, ksStillHim: ksIs(jones.ksWith[0], c),
        ksNotOther: !ksIs(jones.ksWith[0], by('SMITH, JOHN', '1A')),
        memory: (knownInmates['SO:0443608'] || {}).dietType,
        oldMemory: !!knownInmates['NAME:SMITH, JOHN@3C'],
        escort: activeEscorts[0].so, movement: movementLog[movementLog.length - 1].so,
        line: log[log.length - 1].text,
      };
      // Corrected: a wrong number put right, and the haircut request follows.
      haircutList[0].id = '0443608';
      answers.push('0443609');
      await editSOAt(idx(c));
      renderHaircuts();
      out.corrected = { id: c.id, haircut: haircutList.map((h) => h.id).join(','), line: log[log.length - 1].text,
                        memory: !!knownInmates['SO:0443609'], old: !!knownInmates['SO:0443608'] };
      // Six digits asks first.
      answers.push('443609', false);
      await editSOAt(idx(by('JONES, BOB', '2B')));
      out.shortAsked = said.some((x) => /usually 7/.test(x)) && realSoOf(by('JONES, BOB', '2B')) === '';
      return out;
    });
    t.ok(r.button, 'a row with no number shows an ADD button');
    t.ok(r.notDigits, 'letters are refused');
    t.ok(r.clash, "another man's number is refused, naming him");
    t.eq(r.added.id, '0443608', 'the number goes on the roster row');
    t.ok(r.added.ks === '0443608' && r.added.ksStillHim && r.added.ksNotOther,
      'the keep separate about him follows the new number, and still not his namesake', JSON.stringify(r.added));
    t.ok(r.added.memory === 'LOW SODIUM' && !r.added.oldMemory, 'his remembered diet moves to the number', JSON.stringify(r.added));
    t.ok(r.added.escort === '0443608' && r.added.movement === '0443608', 'an open escort and the movement sheet take the number');
    t.ok(/SO NUMBER ADDED: SMITH, JOHN \(3C\) 0443608/.test(r.added.line), 'the log says it was added', r.added.line);
    t.ok(r.corrected.id === '0443609' && r.corrected.haircut === '0443609', 'a correction carries the haircut request with it', JSON.stringify(r.corrected));
    t.ok(r.corrected.memory && !r.corrected.old, 'and the memory under the old number goes');
    t.ok(/SO NUMBER CORRECTED: SMITH, JOHN \(3C\) 0443608 → 0443609/.test(r.corrected.line), 'the log keeps both numbers', r.corrected.line);
    t.ok(r.shortAsked, 'a number that is not 7 digits is asked about first, and "fix it" changes nothing');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
