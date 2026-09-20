'use strict';
// "It triggers but it's an old copy."
//
// The log-on task fired, the app opened, and it was an old build. The file on the share was
// right -- one copy, current, correct. What was old was the WINDOW: the task had opened the
// app that morning and the file was replaced afterwards, so the page kept showing what it
// loaded. Nothing was broken, and there was no way to tell by looking.
//
// That is not a one-off. It is the ordinary shape of this app: a file on a share, opened by a
// browser, and a browser holds what it loaded. The same thing happens when second shift
// updates the share on Tuesday and this window has been open since Monday -- and that one is
// worse, because nobody on this post did anything to cause it.
//
// So the app reads the build marker out of the file it was launched from and compares it with
// its own. A local file read on a mapped drive; nothing goes near a network.

const { withApp, FAKE_SHARE } = require('../lib');

const seeded = `localStorage.setItem('jail_inventory_done','skip');`;

// A share whose app file carries whatever build the test wants. FAKE_SHARE's file handles
// return text, which is all this needs.
const shareWithBuild = (build, where) => `
  (${FAKE_SHARE.toString()})();
  (function () {
    const target = ${JSON.stringify(where)} === 'root'
      ? window.__share
      : window.__share.__dirs['Post Monitor Backup-Handoff Folder'];
    const body = ${JSON.stringify(build)}
      ? 'x'.repeat(500) + ' Build ' + ${JSON.stringify(build)} + ' more markup'
      : 'no marker in here at all';
    const realGet = target.getFileHandle;
    target.getFileHandle = async (n, o) => {
      if (String(n).toLowerCase() === 'post_monitor.html') {
        return {
          name: n,
          getFile: async () => ({
            size: body.length,
            lastModified: 1000,
            text: async () => body,
            slice: () => ({ text: async () => body }),
          }),
        };
      }
      return realGet(n, o);
    };
  })();
`;

const link = (page) => page.evaluate(async () => {
  handoffDirHandle = window.__share;
  await resolveUnitSubfolders();
});

const check = (page) => page.evaluate(async () => {
  await checkFolderBuild();
  const bar = document.getElementById('staleBuildBar');
  return {
    shown: bar.style.display !== 'none',
    text: bar.textContent.replace(/\s+/g, ' ').trim(),
    mine: document.getElementById('staleBuildMine').textContent,
    theirs: document.getElementById('staleBuildTheirs').textContent,
    folderBuild: folderBuild,
    events: log.filter((e) => e.type === 'event').map((e) => e.text),
  };
});

exports.name = 'the window notices when the folder has a newer app';

exports.run = async (base, t) => {
  // ---- The app knows its own build --------------------------------------------------------
  // Off the footer, deliberately. AGENTS.md says the number lives in three places; a fourth
  // that only this code reads is a fourth to forget to bump, and then this check silently
  // compares against a stale constant and never fires.
  await withApp(base, { init: seeded }, async (page, pageErrors) => {
    const own = await page.evaluate(() => ({
      build: myBuild(),
      footer: document.getElementById('buildFooter').textContent.trim(),
    }));
    t.soft(/^\d{4}-\d{2}-\d{2}\.\d+/.test(own.build || ''), 'it can read its own build',
      String(own.build));
    t.soft(own.footer.indexOf(own.build) !== -1, 'and it is the one on the footer',
      JSON.stringify(own));
    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Dotted build numbers compare as numbers ----------------------------------------------
  // ".190" is not less than ".99", which is what comparing them as text would say -- and that
  // is exactly the range this app is in.
  await withApp(base, { init: seeded }, async (page) => {
    const cmp = await page.evaluate(() => [
      ['2026-07-26.194', '2026-07-26.193', true,  'one build up is newer'],
      ['2026-07-26.193', '2026-07-26.194', false, 'and one build down is not'],
      ['2026-07-26.190', '2026-07-26.99',  true,  '190 is newer than 99, not older'],
      ['2026-07-26.193', '2026-07-26.193', false, 'the same build is not newer than itself'],
      ['2026-08-01.1',   '2026-07-26.999', true,  'a later date wins whatever the number'],
      ['2026-07-26.13.5', '2026-07-26.13.2', true, 'and a third part is compared too'],
      ['not a build',    '2026-07-26.193', false, 'nonsense is never newer'],
    ].map(([a, b, want, why]) => ({ got: buildNewer(a, b), want, why, a, b })));
    cmp.forEach((c) => t.soft(c.got === c.want, c.why, `${c.a} vs ${c.b} -> ${c.got}`));
  });

  // ---- A newer copy in the folder ------------------------------------------------------------
  await withApp(base, { init: seeded + shareWithBuild('2099-01-01.999', 'backup') },
    async (page, pageErrors) => {
      const quiet = await page.evaluate(() =>
        document.getElementById('staleBuildBar').style.display);
      t.eq(quiet, 'none', 'nothing is said before the folder is even linked');

      await link(page);
      const out = await check(page);
      t.soft(out.shown, 'a newer build in the folder is called out', out.text);
      t.eq(out.theirs, '2099-01-01.999', 'naming the build that is in the folder');
      t.soft(/^\d{4}-\d{2}-\d{2}\.\d+/.test(out.mine), 'and the one in this window', out.mine);
      t.soft(/newer copy of the app in the unit folder/i.test(out.text),
        'in words that say nothing is broken', out.text);
      t.soft(/reloading loses nothing/i.test(out.text),
        'and that the shift is not at risk, because that is the reason people leave it',
        out.text);
      t.soft(/close the window and open it again/i.test(out.text),
        'with the answer for when a reload is served from cache, which it can be on file://',
        out.text);
      t.soft(/NEWER APP IN THE UNIT FOLDER: this window is .*the folder has 2099-01-01\.999/
        .test(out.events.join('|')),
        'and it goes in the log, so a shift that ran on an old build can be told afterwards',
        out.events.slice(-1)[0]);

      t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
    });

  // Found in the unit folder itself as well -- not every post keeps the app in the same place.
  await withApp(base, { init: seeded + shareWithBuild('2099-01-01.999', 'root') }, async (page) => {
    await link(page);
    const out = await check(page);
    t.soft(out.shown, 'a copy sat in the unit folder root is found too', out.text);
    t.eq(out.theirs, '2099-01-01.999', 'and named');
  });

  // ---- The quiet cases, which are nearly all of them --------------------------------------------
  // This bar must be right or it is worse than nothing: a warning that shows on a correct
  // setup is one people learn to ignore, and then it does not work on the day it matters.
  for (const [build, where, why] of [
    ['1999-01-01.1', 'backup', 'an OLDER copy in the folder says nothing -- this window is ahead'],
    [null, 'backup', 'a file with no build marker in it says nothing'],
  ]) {
    await withApp(base, { init: seeded + shareWithBuild(build, where) }, async (page) => {
      await link(page);
      const out = await check(page);
      t.soft(!out.shown, why, out.text);
      t.eq(out.folderBuild, null, 'and nothing is remembered as newer');
    });
  }

  // The same build, which is the ordinary state of every healthy post every day.
  await withApp(base, { init: seeded + `(${FAKE_SHARE.toString()})();` }, async (page) => {
    const same = await page.evaluate(async () => {
      (function () {
        const body = 'x'.repeat(500) + ' Build ' + myBuild() + ' more markup';
        window.__share.__dirs['Post Monitor Backup-Handoff Folder'].getFileHandle = async () => ({
          getFile: async () => ({ size: body.length, lastModified: 1, text: async () => body,
                                  slice: () => ({ text: async () => body }) }),
        });
      })();
      handoffDirHandle = window.__share;
      await resolveUnitSubfolders();
      await checkFolderBuild();
      return { shown: document.getElementById('staleBuildBar').style.display !== 'none',
               logged: log.filter((e) => /NEWER APP/.test(e.text || '')).length };
    });
    t.soft(!same.shown, 'the matching build a healthy post runs every day says nothing');
    t.eq(same.logged, 0, 'and writes nothing to the log');
  });

  // No folder linked at all: there is nothing to compare against, and it must not guess.
  await withApp(base, { init: seeded }, async (page) => {
    const none = await page.evaluate(async () => {
      handoffDirHandle = null; outDirHandle = null;
      await checkFolderBuild();
      return document.getElementById('staleBuildBar').style.display;
    });
    t.eq(none, 'none', 'no folder, nothing said');
  });

  // ---- It does not re-read a file nobody has touched ---------------------------------------------
  // A 4MB file on a mapped drive, on a loop, for one string. The check runs on a timer, so the
  // cost of it being wrong is paid every half hour forever.
  await withApp(base, { init: seeded + shareWithBuild('2099-01-01.999', 'backup') }, async (page) => {
    const reads = await page.evaluate(async () => {
      handoffDirHandle = window.__share;
      await resolveUnitSubfolders();
      let opened = 0;
      const dir = window.__share.__dirs['Post Monitor Backup-Handoff Folder'];
      const body = 'x'.repeat(500) + ' Build 2099-01-01.999 more';
      dir.getFileHandle = async () => ({
        getFile: async () => ({
          size: body.length, lastModified: 4242,
          text: async () => { opened++; return body; },
          slice: () => ({ text: async () => { opened++; return body; } }),
        }),
      });
      await checkFolderBuild();
      const first = opened;
      await checkFolderBuild();
      await checkFolderBuild();
      return { first, after: opened };
    });
    t.eq(reads.first, 1, 'the file is read once');
    t.eq(reads.after, 1, 'and not again while its timestamp is unchanged');
  });

  // ---- The bar is not on a hair trigger -----------------------------------------------------------
  // Thirty minutes, not every tick. tick() runs once a second and this touches a network share.
  await withApp(base, { init: seeded + shareWithBuild('2099-01-01.999', 'backup') }, async (page) => {
    const paced = await page.evaluate(async () => {
      handoffDirHandle = window.__share;
      await resolveUnitSubfolders();
      let calls = 0;
      const real = checkFolderBuild;
      checkFolderBuild = async () => { calls++; lastBuildCheck = Date.now(); };
      lastBuildCheck = 0;
      for (let i = 0; i < 40; i++) tick();
      return { calls, gap: BUILD_CHECK_MS };
    });
    t.eq(paced.calls, 1, `forty ticks, one look at the folder -- got ${paced.calls}`);
    t.soft(paced.gap >= 10 * 60000, 'and the gap between looks is measured in tens of minutes',
      String(paced.gap));
  });

// ---- The same sentence, four times, in two minutes ---------------------------------------------
// From a real shift log: 08:14, 08:14, 08:14, 08:15, all saying the folder had a newer app.
// It was meant to say that once. The cause was two things reading as the same thing: a folder
// read that timed out returned null, exactly like a folder with no app in it -- so a flapping
// share cleared what the window knew, then found it again, and announced it again. The shift
// log is a record and it does not get to fill up with one sentence.
  const SHARE = (build, failEvery) => `
    let calls = 0;
    window.__mk = (b) => ({
      name: 'Deputy APP', kind: 'directory',
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      getFileHandle: async () => {
        calls++;
        if (${failEvery} && calls % ${failEvery} === 0) throw new Error('share went away');
        return { getFile: async () => ({
          lastModified: calls, size: 100,
          slice: () => ({ text: async () => 'Build ' + b }),
          text: async () => 'Build ' + b }) };
      },
    });
    window.__share = window.__mk('${build}');
  `;

  // A share that drops every other look, which is what a flapping network does.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');`
                              + SHARE('2099-01-01.9', 2) }, async (page) => {
    const out = await page.evaluate(async () => {
      handoffDirHandle = window.__share; outDirHandle = null;
      for (let i = 0; i < 8; i++) await checkFolderBuild();
      return { said: log.filter((e) => /NEWER APP/.test(e.text || '')).length,
               bar: document.getElementById('staleBuildBar').style.display };
    });
    t.eq(out.said, 1, 'the newer copy is announced once, however often the share flaps');
    t.soft(out.bar === 'block',
      'and the bar stays up through a read that failed, rather than blinking away', out.bar);
  });

  // A different newer build genuinely appearing later is still worth saying.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');`
                              + SHARE('2099-01-01.9', 0) }, async (page) => {
    const said = await page.evaluate(async () => {
      handoffDirHandle = window.__share; outDirHandle = null;
      await checkFolderBuild();
      await checkFolderBuild();
      handoffDirHandle = window.__mk('2099-02-02.1');   // somebody drops a newer one in
      await checkFolderBuild();
      return log.filter((e) => /NEWER APP/.test(e.text || '')).map((e) => e.text);
    });
    t.eq(said.length, 2, 'a genuinely different build is still announced');
    t.soft(/2099-02-02\.1/.test(said[1]), 'naming the new one', said[1]);
  });
};
