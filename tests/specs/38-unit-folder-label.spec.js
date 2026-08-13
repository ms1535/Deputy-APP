'use strict';
// "It's still having issues with linking the unit folder -- it's saying the E5Roster folder and
//  the post is E5 and won't clear out."
//
// E5ROSTER came from the app's own suggestion. The Housing Post box read "e.g., E5 Roster" for
// months, postName() strips spaces and upper-cases, and the folder was stamped with the result.
// Later the post was typed as plain E5 and the two stopped matching.
//
// That alone would be a nuisance. What made it a trap is that there was no way out of it:
//
//   stampFolderUnit() only ever wrote a stamp when there was none -- claiming an unclaimed
//   folder and relabelling one are different acts, and only the first was possible;
//
//   the bar's one button re-picks the folder, and the wrong label is INSIDE the folder, so
//   picking the same folder again changed nothing.
//
// So the warning could not be cleared from the app at all, and it sat on a working post telling
// a deputy their paperwork was going to another unit.

const { withApp } = require('../lib');

const SHARE = () => {
  const files = {};
  const mk = (name) => ({
    name, kind: 'directory',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    entries: async function* () {},
    getDirectoryHandle: async (n, o) => (o && o.create ? mk(n) : (() => {
      const e = new Error('nf'); e.name = 'NotFoundError'; throw e; })()),
    getFileHandle: async (n, o) => {
      if (!(n in files) && !(o && o.create)) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e; }
      return {
        name: n,
        getFile: async () => ({ text: async () => files[n] || '', arrayBuffer: async () => new ArrayBuffer(0) }),
        createWritable: async () => ({ write: async (d) => { files[n] = String(d); }, close: async () => {} }),
      };
    },
  });
  window.__share = mk('Deputy APP');
  window.__files = files;
};

const stamped = (page, unit) => page.evaluate((u) => {
  window.__files['PostMonitor_Unit.json'] = JSON.stringify({ post: u, stampedAt: new Date().toISOString() });
  handoffDirHandle = window.__share;
  outDirHandle = window.__share;
}, unit);

const view = (page) => page.evaluate(() => ({
  bar: document.getElementById('unitMismatchBar').style.display === 'block',
  folder: folderUnit,
  mine: postName(),
  label: (window.__files['PostMonitor_Unit.json'] || '')
    ? JSON.parse(window.__files['PostMonitor_Unit.json']).post : null,
}));

exports.name = 'a unit folder whose label is only a different spelling';

exports.run = async (base, t) => {
  // ---- The two spellings are one post ---------------------------------------------------------
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page, pageErrors) => {
    const same = await page.evaluate(() => ({
      roster: samePost('E5ROSTER', 'E5'),
      spaced: samePost('E5 Roster', 'E5'),
      pod: samePost('B4 POD', 'B4'),
      unit: samePost('E5 UNIT', 'E5'),
      housing: samePost('HOUSING E5', 'E5'),
      caseless: samePost('e5', 'E5'),
      other: samePost('B4', 'E5'),
      near: samePost('E5', 'E51'),
      empty: samePost('', 'E5'),
      onlyNoise: samePost('ROSTER', 'E5'),
    }));
    t.soft(same.roster && same.spaced, 'E5 Roster and E5 are the same post, spaced or not');
    t.soft(same.pod && same.unit && same.housing, 'and so are POD, UNIT and HOUSING spellings');
    t.soft(same.caseless, 'case does not make a second unit');
    t.soft(!same.other, 'but B4 is not E5');
    t.soft(!same.near, 'and E5 is not E51 -- the check must not blur real units together');
    t.soft(!same.empty && !same.onlyNoise, 'and a blank or a bare noise word matches nothing');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The reported state, and it clears itself ------------------------------------------------
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page, pageErrors) => {
    await stamped(page, 'E5ROSTER');
    const out = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      await checkFolderUnit();
      return { bar: document.getElementById('unitMismatchBar').style.display === 'block',
               folder: folderUnit,
               label: JSON.parse(window.__files['PostMonitor_Unit.json']).post };
    });
    t.soft(!out.bar, 'the warning does not come up for a folder that is only spelled differently');
    t.eq(out.folder, 'E5', 'and the app settles on the post as it is typed now');
    t.eq(out.label, 'E5', 'writing the tidier spelling back, so it stops being asked again');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- A genuinely different unit is still stopped ----------------------------------------------
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page, pageErrors) => {
    await stamped(page, 'B4');
    const out = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      await checkFolderUnit();
      return { bar: document.getElementById('unitMismatchBar').style.display === 'block',
               label: JSON.parse(window.__files['PostMonitor_Unit.json']).post,
               text: document.getElementById('unitMismatchBar').textContent.replace(/\s+/g, ' ') };
    });
    t.soft(out.bar, "B4's folder on an E5 post still stops the deputy");
    t.eq(out.label, 'B4', 'and nothing is relabelled behind their back');
    t.soft(/This IS my folder/.test(out.text),
      'but there is now a way to say the label is wrong', out.text);
    t.soft(/Link this unit's folder/.test(out.text),
      'alongside the one that picks a different folder', out.text);

    // Saying it really is this post's folder is what fixes the label -- the thing that was
    // impossible before, because the wrong label lives inside the folder and re-picking the
    // same folder changes nothing.
    const fixed = await page.evaluate(async () => {
      window.__said = [];
      // Both channels: the reassurance is on the question, not on the confirmation afterwards.
      appConfirm = async (m) => { window.__said.push(m); return true; };
      appAlert = async (m) => { window.__said.push(m); };
      await fixFolderLabel();
      return { bar: document.getElementById('unitMismatchBar').style.display === 'block',
               label: JSON.parse(window.__files['PostMonitor_Unit.json']).post,
               said: window.__said.join(' | '),
               events: log.filter((e) => e.type === 'event').map((e) => e.text) };
    });
    t.eq(fixed.label, 'E5', 'the folder is relabelled');
    t.soft(!fixed.bar, 'and the warning goes');
    t.soft(/UNIT FOLDER RELABELLED: was B4, now E5/.test(fixed.events.join('|')),
      'with both names on the log, because this is somebody overriding a safety check',
      fixed.events.slice(-1)[0]);
    t.soft(/Nothing in the folder is moved or deleted/.test(fixed.said),
      'and it says what it does not do, since the button reads alarming', fixed.said);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Backing out leaves it exactly as it was.
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page) => {
    await stamped(page, 'B4');
    const out = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      await checkFolderUnit();
      appConfirm = async () => false;
      appAlert = async () => {};
      await fixFolderLabel();
      return { label: JSON.parse(window.__files['PostMonitor_Unit.json']).post,
               bar: document.getElementById('unitMismatchBar').style.display === 'block' };
    });
    t.eq(out.label, 'B4', 'declining changes nothing');
    t.soft(out.bar, 'and the warning stays up');
  });

  // And it refuses to write a blank label.
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page) => {
    await stamped(page, 'B4');
    const out = await page.evaluate(async () => {
      document.getElementById('postInput').value = '';
      window.__said = '';
      appConfirm = async () => true;
      appAlert = async (m) => { window.__said = m; };
      await fixFolderLabel();
      return { label: JSON.parse(window.__files['PostMonitor_Unit.json']).post, said: window.__said };
    });
    t.eq(out.label, 'B4', 'with no post typed in, nothing is relabelled');
    t.soft(/Put the housing post in first/.test(out.said), 'and it says why', out.said);
  });

  // ---- The box stops suggesting the spelling that caused it -------------------------------------
  await withApp(base, { init: `(${SHARE.toString()})();` }, async (page) => {
    const ph = await page.evaluate(() => document.getElementById('postInput').placeholder);
    t.soft(!/roster/i.test(ph),
      'the Housing Post box no longer offers "E5 Roster" as the example -- it is where E5ROSTER '
      + 'came from in the first place', ph);
  });
};
