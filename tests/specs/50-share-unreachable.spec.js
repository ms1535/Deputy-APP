'use strict';
// The county network went down mid-shift and the app went with it: forms wouldn't open to
// print, and the folder picker wouldn't let the deputy switch to somewhere local.
//
// The cause is that a handle to a dead mapped drive does not fail, it waits -- Windows keeps
// retrying SMB on its own schedule. Reading a blank form tries five candidate filenames, so
// the deputy sat through five of those and reasonably concluded the app had frozen. Nothing
// in here had a concept of "the share is gone"; the only folder trouble it knew about was a
// lapsed browser permission, and pressing Allow cannot fix a share that isn't there.
//
// These specs hold the three things that were wrong: folder calls have to give up, the
// deputy has to be told which of the two problems it is, and the way out has to actually
// lead somewhere.

const { withApp } = require('../lib');

// A directory handle that behaves like a dead share: every call hangs forever.
const DEAD_SHARE = () => {
  const never = () => new Promise(() => {});
  const dir = {
    name: 'Deputy APP', kind: 'directory',
    queryPermission: never,
    requestPermission: never,
    getFileHandle: never,
    getDirectoryHandle: never,
    entries: () => ({ next: never, [Symbol.asyncIterator]() { return this; } }),
  };
  window.__deadShare = dir;
  window.showDirectoryPicker = async (opts) => {
    window.__pickerOpts = opts || {};
    return window.__live || dir;
  };
};

// Seeds the app with the dead handle already linked, the way it is on a reopened app whose
// share has since gone down.
const linkDead = `
  ${DEAD_SHARE.toString().replace(/^\(\)\s*=>\s*\{/, '').replace(/\}$/, '')}
`;

exports.name = 'the share is gone, and the app has to say so and keep going';

exports.run = async (base, t) => {

  // --------------------------------------------------------------------------
  // A folder call against a dead share has to give up, and quickly. Without the
  // stopwatch this never settles at all.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);

    const timing = await page.evaluate(async () => {
      const dead = window.__deadShare;
      const started = Date.now();
      let name = null;
      try { await folderOp(dead.getFileHandle('SHR-CC-155.pdf')); }
      catch (e) { name = e && e.name; }
      return { ms: Date.now() - started, name };
    });
    t.eq(timing.name, 'FolderTimeoutError', 'a folder call against a dead share gives up');
    t.ok(timing.ms < 8000, 'and does so in seconds, not on SMB\'s schedule', `took ${timing.ms}ms`);
  });

  // --------------------------------------------------------------------------
  // Listing is the one that hangs at startup, and a for-await cannot be raced
  // from outside -- the iterator has to be stepped by hand.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const listed = await page.evaluate(async () => {
      const started = Date.now();
      let name = null;
      try { for await (const _ of folderEntries(window.__deadShare)) { break; } }
      catch (e) { name = e && e.name; }
      return { ms: Date.now() - started, name };
    });
    t.eq(listed.name, 'FolderTimeoutError', 'listing a dead share gives up too');
    t.ok(listed.ms < 8000, 'and in seconds', `took ${listed.ms}ms`);
  });

  // --------------------------------------------------------------------------
  // Reading a blank must not sit through one timeout per candidate filename.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const find = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      formsDirHandle = null;
      const started = Date.now();
      const got = await findBlankPdf('conduct');
      return { ms: Date.now() - started, got: got === null, unreachable: folderUnreachable };
    });
    t.ok(find.got, 'a blank cannot be read from a dead share, and that comes back as nothing');
    t.ok(find.unreachable, 'and the app now knows the folder is unreachable');
    // Five candidate names at four seconds each is the failure this replaces.
    t.ok(find.ms < 8000, 'it stops at the first timeout rather than one per candidate name',
      `took ${find.ms}ms`);
  });

  // --------------------------------------------------------------------------
  // What the deputy is told. "Press Allow" is the wrong instruction for a share
  // that is not there, and it was the only one the bar had.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const bar = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      await findBlankPdf('conduct');          // trips the detection
      updateReconnectBar();
      const el = document.getElementById('reconnectBar');
      return {
        shown: el && el.style.display !== 'none',
        text: (document.getElementById('reconnectRest') || {}).textContent || '',
        lead: (document.getElementById('reconnectLead') || {}).textContent || '',
        btn: (document.getElementById('reconnectBtn') || {}).textContent || '',
      };
    });
    t.ok(bar.shown, 'the bar is up');
    t.ok(/not answering/i.test(bar.lead), 'it says the folder is not answering');
    t.ok(/not something you did|nothing has been lost/i.test(bar.text),
      'it tells the deputy this is not their fault');
    t.ok(/Downloads/.test(bar.text), 'it says where the forms are going instead');
    t.ok(!/choose <strong>Allow<\/strong>/i.test(bar.text) && !/press the button and choose/i.test(bar.text),
      'it does not tell them to press Allow, which cannot fix a share that is down');
    t.ok(/folder/i.test(bar.btn), 'and the button offers a folder, not a permission',
      `button says "${bar.btn}"`);
  });

  // --------------------------------------------------------------------------
  // The way out has to lead somewhere. The picker reopens where it was last used,
  // and when that is the dead share the dialog itself is what hangs -- which is
  // what "it won't let me switch to a local folder" actually was.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const opts = await page.evaluate(async () => {
      // pickHandoffFolder finishes by telling the deputy what it linked. Nothing here is
      // going to press OK on that, and an unanswered modal hangs the spec rather than
      // failing it.
      window.appAlert = async () => {};
      window.appConfirm = async () => true;
      handoffDirHandle = window.__deadShare;
      await findBlankPdf('conduct');
      // Somewhere that answers, for the picker to return.
      window.__live = { name: 'Deputy APP', kind: 'directory',
        queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        entries: async function* () {}, getDirectoryHandle: async () => { throw new Error('no'); },
        getFileHandle: async () => { throw new Error('no'); } };
      try { await pickHandoffFolder(); } catch (e) {}
      return { picker: window.__pickerOpts, stillUnreachable: folderUnreachable };
    });
    t.ok(opts.picker && !('id' in opts.picker),
      'the picker drops the remembered starting point, so it does not open on the dead share');
    t.ok(!opts.stillUnreachable,
      'and once a folder is picked the app is no longer in the unreachable state');
  });

  // --------------------------------------------------------------------------
  // The share coming back clears it without anyone restarting anything.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const back = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      await findBlankPdf('conduct');
      const down = folderUnreachable;
      noteFolderReachable();
      const el = document.getElementById('reconnectBar');
      return { down, up: folderUnreachable, hidden: el && el.style.display === 'none' };
    });
    t.ok(back.down, 'it was down');
    t.ok(!back.up, 'and a folder call that answers clears the state');
    t.ok(back.hidden, 'the bar goes away by itself');
  });

  // --------------------------------------------------------------------------
  // The shift log carries it, because this is the kind of thing that gets asked
  // about afterwards -- why no forms went into the folder for four hours.
  await withApp(base, { init: linkDead }, async (page) => {
    await page.waitForTimeout(400);
    const logged = await page.evaluate(async () => {
      handoffDirHandle = window.__deadShare;
      await findBlankPdf('conduct');
      await findBlankPdf('conduct');       // twice: it must not spam the log
      const down = log.filter(e => /UNIT FOLDER UNREACHABLE/.test(e.text || '')).length;
      noteFolderReachable();
      const up = log.filter(e => /UNIT FOLDER IS BACK/.test(e.text || '')).length;
      return { down, up };
    });
    t.eq(logged.down, 1, 'the outage is logged once, not once per form');
    t.eq(logged.up, 1, 'and so is the recovery');
  });
};
