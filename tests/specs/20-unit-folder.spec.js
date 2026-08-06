'use strict';
// One folder per unit on the share, one copy of the app in each, one post computer each.
// That is the right way round and the app assumes it. What it can't assume is that the
// folder somebody linked is their own -- because every unit's folder is called "Deputy APP".
// Browsing the share from E5's computer and landing in B4's is one mis-click, and it looks
// exactly like landing in the right one: the picker says Deputy APP either way, the three
// subfolders resolve, and everything saves without complaint. Into their folder.
//
// So the folder gets stamped with the unit it belongs to, and the mismatch is said out loud.
// The stamp appears on its own -- linking a folder claims it, and so does the first handoff.

const { withApp, FAKE_SHARE, linkFakeShare } = require('../lib');

const STAMP = 'PostMonitor_Unit.json';
const stampInto = (page, post) => page.evaluate((p) => {
  window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Unit.json'] =
    JSON.stringify({ post: p, stampedAt: new Date().toISOString() });
}, post);
const stampFile = (page) => page.evaluate(() =>
  window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Unit.json'] || null);
const bar = (page) => page.evaluate(() => ({
  shown: document.getElementById('unitMismatchBar').style.display === 'block',
  theirs: document.getElementById('unitFolderPost').textContent,
  mine: document.getElementById('unitAppPost').textContent,
}));

exports.name = 'one folder per unit, and the app can tell whose it is';

exports.run = async (base, t) => {
  // ---- A folder with no stamp is claimed by the post that links it -------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      await checkFolderUnit();
    });
    const written = JSON.parse(await stampFile(page) === 'written' ? '{"post":"E5"}' : await stampFile(page) || 'null');
    t.soft(written && written.post === 'E5', 'linking an unclaimed folder stamps it for this post',
      JSON.stringify(written));
    t.soft((await bar(page)).shown === false, 'and nothing is in the way');
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Somebody else's folder ---------------------------------------------------------------
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    await stampInto(page, 'B4');
    await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      await checkFolderUnit();
    });

    const v = await bar(page);
    t.soft(v.shown, 'a folder belonging to another unit is called out');
    t.soft(v.theirs === 'B4' && v.mine === 'E5', 'naming both units, so it is obvious which way round it is',
      `${v.theirs} / ${v.mine}`);
    t.soft(await page.evaluate(() => unitMismatch()), 'and the app knows it');

    // Their stamp is not overwritten -- it is how their own computer knows the folder is theirs.
    t.soft(/"post": ?"B4"/.test(await stampFile(page) || ''), 'and their stamp is left alone',
      String(await stampFile(page)).slice(0, 60));

    // Linking the right one clears it.
    await page.evaluate(async () => {
      window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Unit.json'] =
        JSON.stringify({ post: 'E5' });
      await checkFolderUnit();
    });
    t.soft((await bar(page)).shown === false, 'and it goes away once the right folder is linked');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Neither a blank post box nor an unstamped folder is evidence of anything.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    await stampInto(page, 'B4');
    await page.evaluate(async () => { document.getElementById('postInput').value = ''; await checkFolderUnit(); });
    t.soft((await bar(page)).shown === false, 'no post typed in yet is not a mismatch');

    await page.evaluate(async () => {
      document.getElementById('postInput').value = 'e5 ';     // typed however
      await checkFolderUnit();
    });
    t.soft((await bar(page)).shown, 'and the post name is matched however it is typed');
  });

  // ---- The one door that reaches past the folders --------------------------------------------
  // A handoff carries the unit it was saved on. Taking B4's into E5's app replaces this unit's
  // roster with another unit's, which is the exact thing the folders exist to prevent.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await linkFakeShare(page);
    const mine = JSON.stringify([{ id: '1', cell: '1A', name: 'OURS, OWEN', tags: [] }]);
    const theirs = JSON.stringify([{ id: '9', cell: '13A', name: 'THEIRS, TERRY', tags: [] }]);

    const out = await page.evaluate(async ({ mine, theirs }) => {
      localStorage.setItem('jail_universal_roster', mine);
      document.getElementById('postInput').value = 'E5';
      window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json'] =
        JSON.stringify({
          format: 2, data: { jail_universal_roster: theirs },
          handoff: { savedAt: new Date().toISOString(), savedBy: 'Deputy Jones', post: 'B4', instanceId: 'other' },
        });
      window.__asked = '';
      // Yes to the ordinary "pick up the shift?", no to the one about the other unit.
      appConfirm = async (m) => {
        if (/saved on/.test(m)) { window.__asked = m; return false; }
        return true;
      };
      appAlert = async () => {};
      await loadHandoff();
      return { asked: window.__asked, roster: localStorage.getItem('jail_universal_roster') };
    }, { mine, theirs });

    t.soft(/saved on B4, and this post is E5/.test(out.asked),
      'picking up another unit\'s shift asks first, naming both', out.asked.split('\n')[0]);
    t.soft(/wrong unit's folder is linked/.test(out.asked),
      'and says what it usually means', out.asked);
    t.soft(out.roster === mine, 'saying no leaves this unit\'s roster alone');

    // Said yes on purpose -- somebody covering a post really can be handed another unit.
    const after = await page.evaluate(async () => {
      appConfirm = async () => true;
      await loadHandoff();
      return localStorage.getItem('jail_universal_roster');
    });
    t.soft(after === theirs, 'and yes still means yes -- it warns, it does not refuse');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Same unit, no question asked. A handoff between shifts on one post is the normal case and
  // must not grow a dialog.
  await withApp(base, { init: `(${FAKE_SHARE.toString()})();` }, async (page) => {
    await linkFakeShare(page);
    const asked = await page.evaluate(async () => {
      document.getElementById('postInput').value = 'E5';
      window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json'] =
        JSON.stringify({
          format: 2, data: { jail_universal_roster: JSON.stringify([{ id: '1', cell: '1A', name: 'A, B', tags: [] }]) },
          handoff: { savedAt: new Date().toISOString(), savedBy: 'Deputy Simms #1535', post: 'E5', instanceId: 'other' },
        });
      let n = 0;
      appConfirm = async () => { n++; return true; };
      appAlert = async () => {};
      await loadHandoff();
      return n;
    });
    t.eq(asked, 1, 'one question -- the ordinary "pick up the shift?" and nothing extra');
  });
};
