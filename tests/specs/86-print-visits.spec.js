'use strict';
// "There used to be a way to print off what visits were happening for the day, I don't see
//  that anymore." No earlier print could be found in history, so the Video Visits box now has
//  one: what is still to go, by time, with the cell looked up from the roster.

const { withApp } = require('../lib');
const INIT = `localStorage.setItem('jail_inventory_done','skip'); localStorage.setItem('jail_bodycam_reminder','off');`;

exports.name = 'Print Today\'s Visits lists the visits still to go';

exports.run = async (base, t) => {
  await withApp(base, { init: INIT }, async (page, pageErrors) => {
    const out = await page.evaluate(async () => {
      currentRoster = [{ id: '0100001', cell: '2B', name: 'ALPHA, ANDREW', tags: [] }];
      document.getElementById('postInput').value = 'E5';
      visits = [{ name: 'ALPHA, ANDREW', time: '14:30', id: 1, conf: '5512' }, { name: 'BRAVO, BRENDAN', time: '09:15', id: 2 }];
      visits.sort((a, b) => a.time.localeCompare(b.time));
      let printed = 0; window.print = () => { printed++; };
      appConfirm = async () => true;
      const btn = !!document.querySelector('button[onclick="printVisits()"]');
      await printVisits();
      const html = document.getElementById('printSheet').innerHTML;
      const events = log.filter((e) => e.type === 'event').map((e) => e.text);
      return { btn, printed, html, events };
    });
    t.ok(out.btn, 'there is a Print Today\'s Visits button');
    t.eq(out.printed, 1, 'it opens the print dialog');
    t.ok(/9:15/.test(out.html) && /2:30/.test(out.html) && out.html.indexOf('BRAVO') < out.html.indexOf('ALPHA'), 'both visits listed in time order', out.html);
    t.ok(/<td>2B<\/td><td>ALPHA, ANDREW/.test(out.html), 'the cell comes from the roster');
    t.ok(out.events.some((e) => e.startsWith('VIDEO VISITS LIST PRINTED: 2')), 'a yes to "did it print" is logged', out.events.join(' | '));
    t.eq(pageErrors.length, 0, 'no page errors', pageErrors.join(' | '));
  });
};
