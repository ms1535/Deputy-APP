'use strict';
// The section headers are divs with an onclick, so without this wiring a keyboard cannot open
// a panel at all and a screen reader has nothing to announce. Also: the app is used on a phone
// during a power outage, so nothing may block pinch-zoom and no row may run off the edge.

const { withApp } = require('../lib');

const PHONE = { context: { hasTouch: true, isMobile: true }, viewport: { width: 390, height: 800 } };

exports.name = 'keyboard, touch and zoom';

exports.run = async (base, t) => {
  await withApp(base, {}, async (page) => {
    await page.waitForTimeout(400);

    const wired = await page.evaluate(() => {
      const hs = Array.from(document.querySelectorAll('.accordion-header'));
      return {
        n: hs.length,
        role: hs.every((h) => h.getAttribute('role') === 'button'),
        tab: hs.every((h) => h.getAttribute('tabindex') === '0'),
        expanded: hs.every((h) => h.hasAttribute('aria-expanded')),
        controls: hs.every((h) => h.hasAttribute('aria-controls')),
        // The two directory panels put an always-visible search box between the header and
        // the content, so anything walking to the panel by nextElementSibling lands on the
        // input instead and aria-expanded sticks on "false".
        controlsRealPanel: hs.every((h) => {
          const id = h.getAttribute('aria-controls');
          const el = id && document.getElementById(id);
          return el && el.classList.contains('accordion-content');
        }),
      };
    });
    t.soft(wired.n > 0, 'there are accordion headers to check');
    t.soft(wired.role, 'every header says it is a button');
    t.soft(wired.tab, 'every header is reachable by tab');
    t.soft(wired.expanded, 'every header reports whether it is open');
    t.soft(wired.controls, 'every header points at the panel it opens');
    t.soft(wired.controlsRealPanel, 'and points at the panel, not a search box next to it');

    // The occasional sections sit behind one toggle. Shut by default, remembered either way,
    // and the panels inside still work once opened.
    const drawer = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('.drawer-item'));
      const shut = items.every((e) => e.getBoundingClientRect().height === 0);
      document.getElementById('drawerToggle').click();
      const open = items.every((e) => e.getBoundingClientRect().height > 0);
      return { n: items.length, shut, open,
               remembered: localStorage.getItem('jail_drawer_open') === '1',
               arrow: document.getElementById('drawerArrow').textContent };
    });
    t.soft(drawer.n === 5, 'five less-used sections are behind the toggle', `found ${drawer.n}`);
    t.soft(drawer.shut, 'they are out of the way until asked for');
    t.soft(drawer.open, 'pressing the toggle brings all five back');
    t.soft(drawer.remembered, 'the choice is remembered');
    t.soft(drawer.arrow === '\u25bc', 'the arrow turns to match');

    const insideWork = await page.evaluate(() => {
      const out = {};
      ['intercomContent', 'supplyContent', 'violationContent'].forEach((id) => {
        const box = document.getElementById(id).closest('.accordion-box');
        box.querySelector('.accordion-header').click();
        const c = document.getElementById(id);
        out[id] = c.style.display === 'flex' && c.getBoundingClientRect().height > 0;
      });
      return out;
    });
    Object.entries(insideWork).forEach(([id, ok]) =>
      t.soft(ok, `${id} still opens normally inside the drawer`));

    const grab = () => page.evaluate(() => {
      const h = Array.from(document.querySelectorAll('.accordion-header'))
        .find((x) => x.textContent.includes('Universal Inmate Roster'));
      return { open: h.nextElementSibling.style.display === 'flex', aria: h.getAttribute('aria-expanded') };
    });
    await page.evaluate(() => {
      Array.from(document.querySelectorAll('.accordion-header'))
        .find((x) => x.textContent.includes('Universal Inmate Roster')).focus();
    });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(350);
    let v = await grab();
    t.soft(v.open === true, 'Enter opens a section');
    t.soft(v.aria === 'true', 'aria-expanded keeps up with Enter');

    const beforeScroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press(' ');
    await page.waitForTimeout(350);
    v = await grab();
    const afterScroll = await page.evaluate(() => window.scrollY);
    t.soft(v.open === false, 'Space closes it again');
    t.soft(v.aria === 'false', 'aria-expanded keeps up with Space');
    t.soft(afterScroll === beforeScroll, 'Space does not scroll the page as well');

    // The mouse has to keep the same state honest.
    const mouse = await page.evaluate(() => {
      const h = Array.from(document.querySelectorAll('.accordion-header'))
        .find((x) => x.textContent.includes('Cell Tracker'));
      h.click();
      return { open: h.nextElementSibling.style.display === 'flex', aria: h.getAttribute('aria-expanded') };
    });
    t.soft(mouse.open === true && mouse.aria === 'true', 'clicking keeps aria-expanded in step');

    const meta = await page.evaluate(() => document.querySelector('meta[name=viewport]').content);
    t.soft(!/user-scalable\s*=\s*no|maximum-scale/.test(meta), 'pinch-zoom is not blocked', meta);
  });

  // On a phone: comfortable targets, and no row running off the edge.
  await withApp(base, PHONE, async (page) => {
    await page.waitForTimeout(400);
    const v = await page.evaluate(() => {
      const hs = Array.from(document.querySelectorAll('.actions-grid button'))
        .map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h > 0);
      const roster = document.querySelector('.add-form.roster');
      roster.closest('.accordion-content').style.display = 'flex';
      const so = document.getElementById('newSO');
      so.value = '2604517';
      return {
        minBtn: Math.min(...hs),
        rowOverflows: roster.scrollWidth > roster.clientWidth,
        soClipped: so.scrollWidth > so.clientWidth,
        pageSideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    t.soft(v.minBtn >= 44, 'quick-action buttons are thumb-sized on touch', `smallest ${v.minBtn}px`);
    t.soft(!v.rowOverflows, 'the add-inmate row fits on a phone');
    t.soft(!v.soClipped, 'a seven-digit SO number is not clipped');
    t.soft(!v.pageSideways, 'the page does not scroll sideways');
  });

  // Desktop keeps its compact layout -- a mouse never matches pointer:coarse.
  await withApp(base, { viewport: { width: 1400, height: 950 } }, async (page) => {
    await page.waitForTimeout(300);
    const h = await page.evaluate(() => Math.round(
      document.querySelector('.actions-grid button').getBoundingClientRect().height));
    t.soft(h < 44, 'desktop buttons stay compact', `${h}px`);
  });

  // ---- The quick actions have to be reachable without scrolling --------------------------------
  // This block grew a row at a time -- nine of its eleven buttons were full width -- until the
  // last one sat below the bottom of the screen on a post computer. Twice a deputy said "I don't
  // see it" about a button that was right there, and both times it was this.
  //
  // Measured at a real post window rather than the suite's roomier default, because the default
  // had it just inside the fold and would have gone green on this forever.
  await withApp(base, {
    init: `localStorage.setItem('jail_inventory_done','skip');`,
    viewport: { width: 930, height: 880 },
  }, async (page) => {
    const seen = await page.evaluate(() => {
      const fold = window.innerHeight;
      const btns = Array.from(document.querySelectorAll('.actions-grid button'));
      return {
        fold,
        n: btns.length,
        below: btns.filter((b) => b.getBoundingClientRect().bottom > fold)
                   .map((b) => b.textContent.trim()),
        clipped: btns.filter((b) => b.scrollWidth > b.clientWidth + 1)
                     .map((b) => b.textContent.trim()),
        tall: (() => {
          // A label that wraps makes its button taller than the ones beside it, which reads as
          // a mistake even when nothing is wrong.
          const h = btns.map((b) => Math.round(b.getBoundingClientRect().height));
          return Math.max(...h) - Math.min(...h);
        })(),
      };
    });
    t.soft(seen.n >= 10, 'the quick actions are found', String(seen.n));
    t.eq(seen.below.length, 0,
      `every quick action is on the screen at ${seen.fold}px tall -- off the bottom: ${JSON.stringify(seen.below)}`);
    t.eq(seen.clipped.length, 0,
      `and none of them has its label cut off -- ${JSON.stringify(seen.clipped)}`);
    t.soft(seen.tall <= 8,
      'and they are the same height as each other, so a wrapped label does not read as a fault',
      String(seen.tall));
  });
};
