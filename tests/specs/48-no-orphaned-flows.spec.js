'use strict';
// A flow nobody can reach.
//
// Every deputy-facing job in here is a function hung on `window` and a button whose onclick
// names it. Delete the button and the function stays: it still parses, the suite still passes
// -- every spec calls these directly, because that is how you test a flow without driving the
// whole UI -- and nothing anywhere says the job cannot be done any more. The app is a screen of
// buttons, so a job with no button is a job that does not exist.
//
// It has happened three times, and the three are worth telling apart.
//
// Ad-Hoc Search was deliberately replaced by the Cell Search checklist that fills the real
// SHR-CC-41. Its button went; its function stayed, and was still being maintained -- a comment
// inside it describes fixing a normalisation bug in code nothing could run. Left there, it was
// a thing a later hand could wire back up, putting a search into the ten-day memory without the
// form that has to go with it.
//
// Lock Down Early was taken out for a reason too (spec 37: the control lives where the event
// happens -- locking down early is ending a man's rec early, so it belongs on his rec row). The
// function outlived the decision by months.
//
// And a later edit dropped the Med Pass and Loss of Rec buttons while both flows stayed in the
// file, which is the case this spec exists to catch: not a decision, an accident, and the app
// looks fine until the shift you need the button.
//
// The rule is the same for all three, and it is the honest one: if the flow is real, it needs a
// way in. If it is not, delete it. Left in between is the state that costs a shift.
//
// Med Pass was then settled the other way, on the deputy's call: "the meds button in the button
// group is sufficient." So the per-inmate TOOK/REFUSED screen, its storage and the MEDS DUE
// counter it fed are gone rather than rehomed. What stays is the MEDS tag on an inmate, the
// morning/night schedule it carries, and the 💊 Meds toggle that marks a round as a med pass.

const { withApp } = require('../lib');

exports.name = 'every flow has a way in';

exports.run = async (base, t) => {
  await withApp(base, {}, async (page) => {
    const found = await page.evaluate(() => {
      const html = document.documentElement.innerHTML;
      const names = [...html.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function/g)]
        .map((m) => m[1]);
      const orphans = [];
      for (const n of new Set(names)) {
        // Its own definition is one use. Anything reachable is named somewhere else too --
        // an onclick, a listener, or another function that calls it.
        const uses = (html.match(new RegExp('\\b' + n + '\\b', 'g')) || []).length;
        if (uses <= 1) orphans.push(n);
      }
      return { total: new Set(names).size, orphans };
    });

    t.soft(found.total > 150,
      'the scan actually found the flows rather than matching nothing', String(found.total));
    t.eq(found.orphans.join(', '), '',
      'no flow is left in the file with nothing able to call it');
  });

  // The ones a deputy would go looking for, named rather than counted -- a count passes just as
  // well when the button that went missing is replaced by an unrelated new one.
  const MUST_BE_CLICKABLE = [
    ['handleRecLossClick', 'loss of rec'],
    ['openSharpsOut', 'razors and clippers out'],
    ['openCleanOut', 'cleaning supplies out'],
    ['addAsk', 'somebody asked for something'],
    ['addAppointment', 'somebody has to be somewhere'],
    ['handleCommissaryPinClick', 'a commissary PIN change'],
    ['printOpenCellList', 'the open/dirty cell list'],
  ];

  await withApp(base, {}, async (page) => {
    const seen = await page.evaluate((names) => {
      const out = {};
      for (const n of names) {
        const el = document.querySelector(`[onclick*="${n}"]`);
        out[n] = !!el && !!el.closest('body') && el.tagName === 'BUTTON';
      }
      return out;
    }, MUST_BE_CLICKABLE.map((p) => p[0]));

    for (const [fn, what] of MUST_BE_CLICKABLE) {
      t.soft(seen[fn], `there is a button for ${what}`, fn + ' has no button naming it');
    }
  });

  // Start Your Shift is the exception that proves the rule, and worth pinning: it has no button
  // of its own on purpose. The big round control reads "Start Your Shift" and runs it whenever
  // no shift is underway, so a second button with the same words was a row of a grid that had
  // already been measured off the bottom of a post screen. What must stay true is that the
  // wording on that control matches the job, or the guided start is reachable only by accident.
  await withApp(base, {}, async (page) => {
    const start = await page.evaluate(() => {
      const html = document.documentElement.innerHTML;
      return {
        duplicated: !!document.querySelector('[onclick*="openShiftStart"]'),
        wired: (html.match(/\bopenShiftStart\b/g) || []).length > 1,
        label: (html.match(/masterBtn\.textContent = "([^"]*Start Your Shift[^"]*)"/) || [])[1] || '',
      };
    });
    t.soft(!start.duplicated,
      'the guided start has no second button repeating the round control', 'a duplicate is back');
    t.soft(start.wired, 'but it is still wired to something');
    t.eq(start.label, 'Start Your Shift',
      'and the control that runs it says so in the words somebody would look for');
  });

  // ---- Med pass: taken out whole, not left half-removed ------------------------------------------
  // Deleting a feature is where dead references get left behind, and this one had threads into
  // the roster tag, the floor tracker header and startup. A leftover call to a function that no
  // longer exists throws where it is called, which here would be the moment somebody tags an
  // inmate MEDS -- the tag is the part being kept.
  await withApp(base, {}, async (page, pageErrors) => {
    const gone = await page.evaluate(() => {
      const html = document.documentElement.innerHTML;
      const dead = ['openMedPass', 'renderMedPass', 'setMedStatus', 'medOverlay', 'medDue',
                    'medOutstanding', 'loadMedPass', 'jail_med_pass']
        .filter((n) => new RegExp('\\b' + n + '\\b').test(html));
      return { dead, overlay: !!document.getElementById('medOverlay') };
    });
    t.eq(gone.dead.join(', '), '', 'nothing of the med pass screen is left behind');
    t.soft(!gone.overlay, 'and its overlay is not still in the page');

    // The half that stays. Tagging a man MEDS asks which pass he is on and writes it to his row.
    const tag = await page.evaluate(async () => {
      currentRoster = [{ id: '0000001', cell: '1A', name: 'ALPHA, ANDREW', tags: [] }];
      saveRosterData(); filterRoster();
      appSelect = async () => 'BOTH';
      await promptMedSchedule(currentRoster[0]);
      return { meds: currentRoster[0].meds, tags: currentRoster[0].tags,
               shown: document.getElementById('rosterList').textContent };
    });
    t.eq(tag.meds, 'BOTH', 'an inmate can still be put on a med schedule');
    t.soft(tag.tags.includes('MEDS'), 'and carries the MEDS tag', JSON.stringify(tag.tags));
    t.soft(/Morning \+ Night/.test(tag.shown),
      'with the pass written out on his row', tag.shown.slice(0, 120));

    // The header used to carry "n MEDS DUE" off the deleted screen's records. With the screen
    // gone the count has no way to come down, so it goes too rather than nagging forever.
    const header = await page.evaluate(() => {
      updateFloorOutSummary();
      return (document.getElementById('floorOutSummary') || { textContent: '' }).textContent;
    });
    t.soft(!/MEDS DUE/.test(header),
      'and the floor tracker header does not report a med count nothing can clear', header);

    t.soft(pageErrors.length === 0, 'no page errors from what was left behind', pageErrors[0]);
  });
};
