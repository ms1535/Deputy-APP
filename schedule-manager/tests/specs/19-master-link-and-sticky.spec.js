'use strict';
// A backup is the file a supervisor already knows how to create, so it must be accepted when
// they choose it as the new shared master. Posts and roster are long tables; their headings must
// stay in sight while the user scrolls.

const { withApp, seed } = require('../lib');

exports.name = 'a backup can become the master and setup tables keep their headings';

exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: Array.from({ length: 30 }, (_, i) => ({ name: 'POST ' + (i + 1), min: 1 })),
      deputies: Array.from({ length: 35 }, (_, i) => ({
        name: 'DEPUTY ' + String(i + 1).padStart(2, '0'), group: 'M/T',
      })),
    }),
  }, async (page, pageErrors) => {
    const linked = await page.evaluate(async () => {
      const backup = JSON.parse(localStorage.getItem('sm_state'));
      let written = '';
      const handle = {
        queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        getFile: async () => ({ text: async () => JSON.stringify(backup) }),
        createWritable: async () => ({
          write: async (value) => { written = String(value); },
          close: async () => {},
        }),
      };
      getFileHandle = async () => handle;
      saveFailed = true;
      syncStatus = 'Master unavailable';
      renderGlobalBanners();
      const before = document.getElementById('globalBanners').textContent;
      const ok = await reloadFromMaster();
      const payload = JSON.parse(written);
      return {
        ok,
        before,
        after: document.getElementById('globalBanners').textContent,
        configured: sharedMasterConfigured,
        status: syncStatus,
        revision: currentRevision,
        wrappedRevision: payload.revision,
        wrappedState: !!payload.state,
      };
    });

    t.soft(linked.ok, 'a normal backup links successfully');
    t.soft(linked.configured, 'the app records the master as connected');
    t.soft(linked.revision === 1 && linked.wrappedRevision === 1 && linked.wrappedState,
      'the backup is upgraded to the revisioned master format', JSON.stringify(linked));
    t.soft(/Connected/.test(linked.status), 'the status changes to Connected', linked.status);
    t.soft(/MASTER SCHEDULE OFFLINE/.test(linked.before) && !/MASTER SCHEDULE OFFLINE/.test(linked.after),
      'the offline warning clears immediately after linking', linked.before + ' -> ' + linked.after);

    const sticky = await page.evaluate(() => {
      setupOpen = true;
      applySetupMode();
      showTab('roster');
      const roster = document.querySelector('#rosterTable thead th');
      const rosterStyle = getComputedStyle(roster);
      const top = rosterStyle.top;
      const rosterPosition = rosterStyle.position;
      showTab('posts');
      // Posts are grouped into sections now, one table each, so it is a class not an id.
      const posts = document.querySelector('.postsTable thead th');
      const postsStyle = getComputedStyle(posts);
      return {
        rosterPosition,
        postsPosition: postsStyle.position,
        top,
        offset: getComputedStyle(document.documentElement).getPropertyValue('--table-sticky-top'),
        rosterOverflow: getComputedStyle(roster.closest('.tablewrap')).overflow,
        postsOverflow: getComputedStyle(posts.closest('.tablewrap')).overflow,
      };
    });

    t.soft(sticky.rosterPosition === 'sticky' && sticky.postsPosition === 'sticky',
      'Roster and Posts headings are sticky', JSON.stringify(sticky));
    t.soft(parseFloat(sticky.top) > 0 && parseFloat(sticky.offset) > 0,
      'the headings stop below the sticky app controls instead of hiding behind them',
      JSON.stringify(sticky));
    t.soft(sticky.rosterOverflow === 'visible' && sticky.postsOverflow === 'visible',
      'the table wrappers do not become a second sticky positioning container',
      JSON.stringify(sticky));
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
