'use strict';
// "When I close the app and reopen it, the folders lose connection and need relinked."
//
// The folder handle survives in IndexedDB. The permission that makes it usable does not --
// Chrome and Edge drop it when the tab closes, and hand it back only after a click. So the
// app opens knowing exactly which folder it wants and unable to read a byte of it.
//
// Two things went wrong with that. The first is that getting it back meant knowing to open
// Post Settings and press LINK. The second is worse: with the folder unreadable, the routing
// caption fell through to "the app can't see the folders inside Deputy APP, so everything is
// going in there loose" -- blaming a folder structure that was fine, and sending the deputy off to
// re-pick the folder to fix something re-picking doesn't fix. Only the sheets line, which is
// hard-ticked, ever showed a tick. That is the display being read at the desk.

const { withApp } = require('../lib');

// A share that answers like a real one: nothing can be read until the permission is granted,
// and the permission starts off lapsed, the way it is every time the app is reopened.
const LOCKED_SHARE = () => {
  const state = { granted: false, denyOnce: false, asked: 0 };
  const gate = () => { if (!state.granted) { const e = new Error('not allowed'); e.name = 'NotAllowedError'; throw e; } };
  const mk = (name) => {
    const files = {}, dirs = {};
    return {
      name, kind: 'directory', __files: files, __dirs: dirs,
      queryPermission: async () => (state.granted ? 'granted' : 'prompt'),
      requestPermission: async () => {
        state.asked++;
        if (state.denyOnce) { state.denyOnce = false; return 'prompt'; }
        state.granted = true;
        return 'granted';
      },
      entries: async function* () { gate(); for (const k of Object.keys(dirs)) yield [k, dirs[k]]; },
      getDirectoryHandle: async (n, o) => {
        gate();
        const hit = Object.keys(dirs).find((x) => x.toLowerCase() === String(n).toLowerCase());
        if (hit) return dirs[hit];
        if (o && o.create) { dirs[n] = mk(n); return dirs[n]; }
        const e = new Error('not found'); e.name = 'NotFoundError'; throw e;
      },
      getFileHandle: async (n, o) => {
        gate();
        if (!(n in files) && !(o && o.create)) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; }
        return {
          name: n,
          getFile: async () => ({ text: async () => files[n] || '', arrayBuffer: async () => new ArrayBuffer(0) }),
          createWritable: async () => ({ write: async () => { files[n] = 'written'; }, close: async () => {} }),
        };
      },
    };
  };
  const root = mk('Deputy APP');
  root.__dirs['Post Monitor Forms for the app'] = mk('Post Monitor Forms for the app');
  root.__dirs['Completed Forms'] = mk('Completed Forms');
  root.__dirs['Post Monitor Backup-Handoff Folder'] = mk('Post Monitor Backup-Handoff Folder');
  window.__share = root;
  window.__perm = state;
  window.showDirectoryPicker = async () => root;
};

// Stands in for the app being closed and reopened: the handle comes back, the grant doesn't.
const REOPENED = async (page) => page.evaluate(async () => {
  handoffDirHandle = window.__share;
  await checkForHandoff();
});

const view = (page) => page.evaluate(() => ({
  bar: document.getElementById('reconnectBar').style.display !== 'none',
  barText: document.getElementById('reconnectBar').textContent.replace(/\s+/g, ' ').trim(),
  named: document.getElementById('reconnectFolderName').textContent,
  caption: document.getElementById('handoffCaption').textContent.replace(/\s+/g, ' ').trim(),
  status: document.getElementById('handoffStatus').textContent,
  needs: handoffNeedsReallow,
  asked: window.__perm.asked,
}));

exports.name = 'the folder that has to be re-allowed every time';

exports.run = async (base, t) => {
  // ---- Reopened, permission lapsed --------------------------------------------------------
  // A post with a shift on it. That matters now: the bar says something different, and much
  // louder, when the app opens with nothing in it -- see the block at the end.
  const WORKING = `localStorage.setItem('jail_universal_roster', JSON.stringify([
      { id: '1', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }]));`;
  await withApp(base, { init: `(${LOCKED_SHARE.toString()})(); ${WORKING}` }, async (page, pageErrors) => {
    await REOPENED(page);
    let v = await view(page);

    t.soft(v.bar, 'a bar at the top says the folder needs re-allowing');
    t.soft(v.named === 'Deputy APP', 'and names the folder it still has', v.named);
    t.soft(/nothing to find again|Nothing is lost/i.test(v.barText),
      'and says nothing is lost, because nothing is', v.barText);
    t.soft(v.needs === true, 'the app knows the difference between this and not linked');

    // The part actually being read. This has to stop saying the folders are missing.
    t.soft(/Waiting on Allow/.test(v.caption), 'Post Settings says what is really wrong', v.caption);
    t.soft(!/going in there loose/.test(v.caption),
      'and no longer blames the folder structure for a dropped permission', v.caption);
    t.soft(!/press CHANGE, pick/i.test(v.caption),
      'and does not send anybody off to re-pick a folder that is already right', v.caption);
    t.soft(/RECONNECT/.test(v.status), 'the status line points at the button', v.status);

    // ---- The first thing touched asks for it back --------------------------------------
    t.soft(v.asked === 0, 'nothing is asked before anything is touched -- a browser will not allow it');
    // Deliberately a button somebody might really press first, not empty space: the ask has
    // to ride along with whatever they were doing, not replace it.
    await page.click('#drawerToggle');
    await page.waitForTimeout(700);

    v = await view(page);
    t.soft(v.asked === 1, 'the first click anywhere asks for the permission back', String(v.asked));
    t.soft(await page.evaluate(() => document.body.classList.contains('drawer-open')),
      'and the button that was pressed still does its own job');
    t.soft(v.bar === false, 'and the bar goes away once it is granted');
    t.soft(v.needs === false, 'the folder is live again');

    const resolved = await page.evaluate(() => ({
      forms: formsDirHandle && formsDirHandle.name,
      done: doneDirHandle && doneDirHandle.name,
      out: outDirHandle && outDirHandle.name,
      caption: document.getElementById('handoffCaption').textContent.replace(/\s+/g, ' ').trim(),
    }));
    t.soft(resolved.forms === 'Post Monitor Forms for the app', 'blanks folder found', resolved.forms);
    t.soft(resolved.done === 'Completed Forms', 'completed forms folder found', resolved.done);
    t.soft(resolved.out === 'Post Monitor Backup-Handoff Folder', 'handoff folder found', resolved.out);
    t.soft((resolved.caption.match(/✓/g) || []).length === 4,
      'and all four lines are ticked, which is what a working setup looks like', resolved.caption);

    // Asked once, not once per click.
    await page.mouse.click(400, 300);
    await page.waitForTimeout(300);
    t.soft((await view(page)).asked === 1, 'and it is asked once, not on every click');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- The prompt gets dismissed ----------------------------------------------------------
  // Then the bar is the way back, and pressing it asks again.
  await withApp(base, { init: `(${LOCKED_SHARE.toString()})(); ${WORKING} window.__perm.denyOnce = true;` },
    async (page, pageErrors) => {
      await REOPENED(page);
      await page.mouse.click(400, 300);
      await page.waitForTimeout(600);

      let v = await view(page);
      t.soft(v.bar, 'a dismissed prompt leaves the bar up');
      t.soft(v.asked === 1, 'and it is not asked again unprompted', String(v.asked));

      await page.evaluate(() => { reconnectHandoffFolder(); });
      await page.waitForTimeout(800);
      v = await view(page);
      t.soft(v.asked === 2, 'the button asks again', String(v.asked));
      t.soft(v.bar === false, 'and this time it comes back');

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- Already allowed --------------------------------------------------------------------
  // The bar must never be up on a working post -- a warning that shows when nothing is wrong
  // is a warning nobody reads when something is.
  await withApp(base, { init: `(${LOCKED_SHARE.toString()})(); window.__perm.granted = true;` },
    async (page, pageErrors) => {
      await REOPENED(page);
      const v = await view(page);
      t.soft(v.bar === false, 'nothing in the way when the folder is working');
      t.soft(v.needs === false, 'and nothing to re-allow');
      t.soft(!/Waiting on Allow/.test(v.caption), 'the caption goes back to the four lines', v.caption);
      t.soft((v.caption.match(/✓/g) || []).length === 4, 'all ticked', v.caption);
      t.soft(v.asked === 0, 'and it never asks for a permission it already has');
      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // ---- Opened with nothing in it, in front of a folder it cannot read yet -------------------
  // The state that cost a deputy a shift. Storage was empty on open, the folder had not been
  // allowed yet -- so the app could not see that the folder was holding the shift, and said
  // nothing about it. The screen was blank with a caption about a browser permission, and they
  // went and restored a backup from the day before instead.
  //
  // Same button, same click. What has to change is what it says is at stake.
  await withApp(base, { init: `(${LOCKED_SHARE.toString()})();` }, async (page, pageErrors) => {
    await REOPENED(page);
    const v = await view(page);

    t.soft(v.bar, 'the bar is up');
    t.soft(/opened with nothing in it/.test(v.barText),
      'and leads with the thing the deputy can see for themselves', v.barText);
    t.soft(/cannot see whether it is holding your shift/.test(v.barText),
      'saying what the app does not know, rather than implying nothing is there', v.barText);
    t.soft(/do not go looking for a backup/i.test(v.barText),
      'and heads off the thing they will otherwise do next', v.barText);
    t.soft(/Allow the folder and get my shift back/.test(v.barText),
      'the button says what pressing it gets you, not what it does technically', v.barText);
    t.soft(/Deputy APP/.test(v.barText),
      'and the folder is still named, because it was named in the other wording too', v.barText);

    // It must not read as routine when it is not.
    t.soft(!/Nothing is lost and there is nothing to find again/.test(v.barText),
      'and it does not tell somebody with a blank screen that nothing is lost', v.barText);
    // Not just the class. The bar carries its ordinary amber as an inline style, so a rule that
    // does not out-rank it leaves the screen unchanged while the spec goes green -- which is
    // exactly what happened the first time this was written.
    const look = await page.evaluate(() => {
      const el = document.getElementById('reconnectBar');
      const cs = getComputedStyle(el);
      return { recover: el.classList.contains('recover'),
               colour: cs.color, border: cs.borderTopColor, bg: cs.backgroundColor };
    });
    const ordinary = await page.evaluate(() => {
      const el = document.getElementById('reconnectBar');
      el.classList.remove('recover');
      const c = getComputedStyle(el).color;
      el.classList.add('recover');
      return c;
    });
    t.soft(look.recover, 'shown as the recovery it is rather than as housekeeping');
    t.soft(look.colour !== ordinary,
      'and it actually looks different on screen, not just in the class list',
      JSON.stringify({ recover: look.colour, ordinary }));

    // And the click still does the whole job: permission back, then the shift offered.
    await page.evaluate(() => {
      window.__share.__dirs['Post Monitor Backup-Handoff Folder'].__files['PostMonitor_Handoff.json'] =
        JSON.stringify({
          format: 2,
          data: { jail_universal_roster: JSON.stringify([{ id: '9', cell: '2B', name: 'BRAVO, BEN', tags: [] }]) },
          handoff: { savedAt: new Date(Date.now() - 3600000).toISOString(), savedBy: 'Dep. Smith #402',
                     post: 'E5', instanceId: 'someone-else' },
        });
    });
    await page.click('#drawerToggle');
    await page.waitForTimeout(900);

    const offered = await page.evaluate(() => ({
      shown: document.getElementById('handoffPrompt').style.display === 'block',
      text: document.getElementById('handoffPromptText').textContent,
      barGone: document.getElementById('reconnectBar').style.display === 'none',
    }));
    t.soft(offered.barGone, 'the bar goes once the folder is allowed');
    t.soft(offered.shown, 'and the shift in the folder is offered straight away', offered.text);
    t.soft(/opened with nothing in it/.test(offered.text),
      'in the wording written for an app that lost its storage', offered.text);
    t.soft(/Press Pick Up Shift to get it back/.test(offered.text),
      'with the one thing to press', offered.text);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Nothing linked at all ---------------------------------------------------------------
  // A deputy on a fresh browser has no folder to reconnect to. That is the LINK case, and
  // the two must not be confused with each other.
  await withApp(base, { init: `(${LOCKED_SHARE.toString()})();` }, async (page) => {
    const v = await page.evaluate(() => ({
      bar: document.getElementById('reconnectBar').style.display !== 'none',
      hint: document.getElementById('settingsHint').textContent,
    }));
    t.soft(v.bar === false, 'no reconnect bar when there is nothing to reconnect to');
    t.soft(/NOT LINKED/.test(v.hint), 'that case still says FOLDER NOT LINKED', v.hint);
  });
};
