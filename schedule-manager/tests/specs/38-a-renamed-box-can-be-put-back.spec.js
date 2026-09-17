'use strict';
// Renaming a box writes the new name into the Word template, because that is the one copy the
// layout page and the printed sheet both read (spec 35). Two things follow from that, and neither
// was handled.
//
// The name the form gave the box was gone for good. Admin issued that form; "Male Programming (F4)"
// is their word for that box, and the only way back to it was Use built-in template, which throws
// away every other change to the form as well.
//
// And a box renamed to something, then left with no post -- a test post someone tried and deleted
// -- kept printing that name on the Admin Schedule as a post that does not exist. It was not on the
// Posts tab to be deleted, because it had never been a post. Nothing on the layout page said it was
// any different from the forty boxes the form legitimately has and nobody staffs.
//
// So the original name is kept, the leftovers are named, and there is a way back.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';

const roster = seed({
  posts: [{ name: 'Control Center', min: 1 }],
  deputies: [{ name: 'MARLETTE', group: 'M/T', post: 'Control Center', certified: true }],
});

exports.name = 'a box renamed by hand can be put back to the name the form gave it';

exports.run = async (base, t) => {
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    const out = await page.evaluate(async (d) => {
      current.date = d;
      setupOpen = true; applySetupMode();
      await refreshAdminPrintGroups(false);
      const g = (cachedAdminPrintGroups || [])
        .find((x) => /Male Programming/.test(x.label || ''));
      const spot = g.startRow + '|' + g.labelCol;

      await createAndLinkPostFromWord('TEST POST 1', '', adminPrintGroupKey(g.label));
      await renameWordFormLabel(g.startRow, g.labelCol, 'TEST POST 1', g.label);
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 300));

      const cellFor = (label) => Array.from(document.querySelectorAll('#pane-printmap .afg-btn'))
        .find((b) => (b.textContent || '').indexOf(label) >= 0);
      const filled = cellFor('TEST POST 1');
      const filledTone = filled ? getComputedStyle(filled.parentNode).backgroundColor : null;
      const anyAuto = Array.from(document.querySelectorAll('#pane-printmap .afg-box.auto'))[0];
      const autoTone = anyAuto ? getComputedStyle(anyAuto).backgroundColor : null;
      const remembered = (state.adminPrintRenames || {})[spot] || '';

      /* The post is deleted off Posts. The name stays on the form, because the form is where the
         rename was written -- this is the state a supervisor cannot get out of on their own. */
      state.posts = state.posts.filter((x) => x.name !== 'TEST POST 1');
      saveState();
      await refreshAdminPrintGroups(true);
      showTab('printmap');
      await new Promise((r) => setTimeout(r, 300));

      const warn = Array.from(document.querySelectorAll('#pane-printmap .banner.warn'))
        .map((b) => (b.textContent || '').replace(/\s+/g, ' ')).join(' ');
      const back = Array.from(document.querySelectorAll('#pane-printmap .banner.warn button'))
        .find((b) => /Call it/.test(b.textContent));
      const backLabel = back ? back.textContent.trim() : null;
      if (back) { back.click(); await new Promise((r) => setTimeout(r, 500)); }

      const sheet = new DOMParser().parseFromString(new TextDecoder().decode(
        (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
        'application/xml').documentElement.textContent;

      return { filledTone, autoTone, remembered, warn, backLabel,
        ghostOnSheet: /TEST POST 1/.test(sheet),
        originalOnSheet: /Male Programming \(F4\)/.test(sheet),
        stillRemembered: !!(state.adminPrintRenames || {})[spot] };
    }, DAY);

    /* A box with a post in it looks the same whether the post got there by name or by hand. There
       is one thing worth knowing on that page -- is anybody printing in this box -- and it used to
       show two. */
    t.softEq(out.filledTone, out.autoTone,
      'a box someone put a post in looks like every other box with a post in it',
      out.filledTone + ' vs ' + out.autoTone);

    t.softEq(out.remembered, 'Male Programming (F4)',
      'renaming a box keeps the name the form gave it', out.remembered);

    t.soft(/carries a name that nobody is printing in/.test(out.warn),
      'a renamed box left with no post is named as such -- it is not one of the boxes the form '
      + 'has and nobody staffs, it is a name somebody here typed', out.warn.slice(0, 160));
    t.soft(/Male Programming \(F4\)/.test(out.warn),
      'and the warning says what the form calls that box', out.warn.slice(0, 200));
    t.softEq(out.backLabel, 'Call it Male Programming (F4) again',
      'with a button that says exactly what pressing it does');

    t.soft(!out.ghostOnSheet,
      'pressing it takes the made-up name off the printed Admin Schedule');
    t.soft(out.originalOnSheet,
      'and puts back what admin calls that box -- without Use built-in template, which would '
      + 'throw away every other change to the form as well');
    t.soft(!out.stillRemembered,
      'and there is nothing left to put back, so the warning does not come again');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
