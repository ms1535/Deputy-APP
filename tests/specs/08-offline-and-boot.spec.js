'use strict';
// Two things that are easy to break by accident and hard to notice:
//
// 1. The app must be one self-contained file. It runs on a jail computer with the network
//    unplugged; a single external <script> or <link> or webfont URL and it is dead on the post.
// 2. It must boot clean. Every panel opened, no exceptions, at desktop and phone width.

const fs = require('fs');
const path = require('path');
const { withApp, ROOT } = require('../lib');

exports.name = 'offline, self-contained, and boots clean';

exports.run = async (base, t) => {
  // ---- nothing may reach the network ----------------------------------------------------
  const html = fs.readFileSync(path.join(ROOT, process.env.APP_FILE || 'post_monitor.html'), 'utf8');
  const external = [];
  const scan = /(?:src|href)\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/gi;
  let m;
  while ((m = scan.exec(html))) external.push(m[1]);
  // url(...) inside CSS, for fonts and images
  const cssUrl = /url\(\s*['"]?((?:https?:)?\/\/[^'")]+)/gi;
  while ((m = cssUrl.exec(html))) external.push(m[1]);
  t.soft(external.length === 0, 'no external script, stylesheet, font or image', external.slice(0, 3).join(', '));

  await withApp(base, {}, async (page, pageErrors) => {
    const requests = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) requests.push(u);
    });

    // Open everything, which is where a lazily-built panel would blow up.
    const panels = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('.accordion-header'))
        .map((h) => h.nextElementSibling && h.nextElementSibling.id).filter(Boolean);
      ids.forEach((id) => {
        const h = Array.from(document.querySelectorAll('.accordion-header'))
          .find((x) => x.nextElementSibling && x.nextElementSibling.id === id);
        if (h && h.nextElementSibling.style.display !== 'flex') h.click();
      });
      return ids;
    });
    await page.waitForTimeout(1200);

    t.soft(panels.length > 0, 'panels were found to open');
    t.soft(requests.filter((u) => !/favicon/.test(u)).length === 0,
      'the running page asks the network for nothing', requests.slice(0, 3).join(', '));
    t.soft(pageErrors.length === 0, 'opening every panel throws nothing', pageErrors[0]);

    // The build marker has to be findable and dated -- it is the first thing to ask for when
    // somebody rings up about the app, and "Build 116" alone cannot say which copy is on the
    // share.
    const marks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('body *'))
        .map((e) => e.childElementCount === 0 ? e.textContent : '')
        .filter((s) => /Build\s+\d{4}-\d{2}-\d{2}\.\d+/.test(s)));
    t.soft(marks.length >= 2, 'the dated build marker appears in the footer and in Post Settings',
      `found ${marks.length}`);
  });

  // ---- and again on a phone --------------------------------------------------------------
  await withApp(base, {
    context: { hasTouch: true, isMobile: true }, viewport: { width: 390, height: 800 },
  }, async (page, pageErrors) => {
    await page.waitForTimeout(900);
    t.soft(pageErrors.length === 0, 'boots clean on a phone too', pageErrors[0]);
  });
};
