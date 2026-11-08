'use strict';
// "The app should check to see if any of the visit screens are down, and if someone from the
//  subday room has a visit it'll need cancelled due to the visitation screen not being
//  operational." A video screen on the Viapath list takes out the visits of everyone in that
//  pod; the deputy is asked to cancel them and, once done, they come off the tracker.

const { withApp } = require('../lib');
const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'a down video screen flags that pod\'s visits for cancelling';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const setup = `
      currentRoster = [{ id: '1', cell: '3A', name: 'ALPHA, ANDREW', tags: [] },
                       { id: '2', cell: '4B', name: 'BRAVO, BRENDAN', tags: [] }];
      visits = [{ name: 'ALPHA, ANDREW (3A)', time: '14:30', id: 11, conf: '55' },
                { name: 'BRAVO, BRENDAN', time: '15:00', id: 12 }];
      viapathIssues = [];
      screenWarned.clear();
    `;
    const run = (answer) => page.evaluate(async ({ setup, answer }) => {
      eval(setup);
      const asked = [];
      appConfirm = async (m) => { asked.push(m); return answer; };
      // A screen with no cell, in pod 3's room.
      viapathIssues.push({ id: 1, cell: '', place: 'SUBDAYROOM', pod: '3', item: 'VIDEO', fault: 'black', atMs: Date.now() });
      const before = log.length;
      await reviewVisitsAgainstScreens();
      return { asked, left: visits.map((v) => v.id), html: document.getElementById('visitList').innerHTML,
               logged: log.slice(before).map((e) => e.text) };
    }, { setup, answer });

    let r = await run(true);
    t.ok(r.asked.length === 1 && /ALPHA/.test(r.asked[0]) && !/BRAVO/.test(r.asked[0]), 'only pod 3\'s visit is raised', r.asked.join(' | '));
    t.eq(r.left.join(','), '12', 'a yes takes it off the tracker; the other pod\'s stays');
    t.ok(r.logged.some((l) => /CANCELLED, SCREEN DOWN: ALPHA/.test(l)), 'and it is logged', r.logged.join(' | '));

    r = await run(false);
    t.eq(r.left.join(','), '11,12', 'leaving them keeps them listed');
    t.ok(/CANCEL VISIT - VIDEO SCREEN DOWN/.test(r.html), 'and marked CANCEL on the row');
    t.ok(!/BRAVO[\s\S]*CANCEL VISIT/.test(r.html.split('ALPHA')[1] || ''), 'the other pod is not marked');

    const again = await page.evaluate(async () => {
      let n = 0; appConfirm = async () => { n++; return false; };
      await reviewVisitsAgainstScreens();
      return n;
    });
    t.eq(again, 0, 'it does not ask a second time about the same visit');

    // A screen reported before pods were asked for (no pod field): the digit in the place is
    // used, or the deputy is asked once -- not silence.
    const legacy = await page.evaluate(async ({ setup }) => {
      eval(setup);
      const asked = []; let prompts = 0;
      appConfirm = async (m) => { asked.push(m); return false; };
      appPrompt = async () => { prompts++; return '3'; };
      viapathIssues.push({ id: 5, cell: '', place: 'SUBDAYROOM', item: 'VIDEO', fault: 'black', atMs: Date.now() });
      await reviewVisitsAgainstScreens();
      return { prompts, raised: asked.length, pod: viapathIssues[0].pod };
    }, { setup });
    t.ok(legacy.prompts === 1 && legacy.pod === '3' && legacy.raised === 1,
      'an older screen with no pod asks which pod, then flags that pod\'s visit', JSON.stringify(legacy));

    // A phone is not a screen.
    const phone = await page.evaluate(async ({ setup }) => {
      eval(setup);
      let n = 0; appConfirm = async () => { n++; return false; };
      viapathIssues.push({ id: 2, cell: '3A', place: '', pod: '', item: 'PHONE', fault: 'x', atMs: Date.now() });
      await reviewVisitsAgainstScreens();
      return n;
    }, { setup });
    t.eq(phone, 0, 'a dead phone does not touch visits');
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
