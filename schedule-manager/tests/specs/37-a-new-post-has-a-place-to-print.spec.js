'use strict';
// Adding a post and giving it somewhere to print were two separate jobs, and only one of them was
// obvious. A post added on Posts either matched a box on the Admin Schedule form by name or it did
// not; nothing said which. If it did not, its deputies came off the printer nowhere at all --
// on Today, counted as working, and absent from the sheet that goes to admin.
//
// That is the failure this whole app exists to prevent, arrived at from a direction nothing was
// watching. The Print map now warns about it afterwards, but afterwards means somebody has to open
// Print map, and the supervisor who added the post had no reason to.
//
// So the question is asked while the post is being made.

const { withApp, seed } = require('../lib');

const DAY = '2026-08-12';

const roster = seed({
  posts: [{ name: 'Control Center', min: 1 }],
  deputies: [{ name: 'MARLETTE', group: 'M/T', post: 'Control Center', certified: true }],
});

// Drive the real dialog: open Posts, press the add button, fill it in, press Add.
const addPostVia = (page, name, choose) => page.evaluate(async (args) => {
  setupOpen = true; applySetupMode();
  showTab('posts');
  await new Promise((r) => setTimeout(r, 60));
  const opened = addPost('regular');
  await new Promise((r) => setTimeout(r, 250));
  const box = document.getElementById('npBox');
  const seen = box ? Array.from(box.options).map((o) => o.textContent) : null;
  document.getElementById('npName').value = args.name;
  if (box && args.choose) {
    const hit = Array.from(box.options).find((o) => o.value === args.choose);
    if (hit) box.value = hit.value;
  }
  /* Press the dialog's own Add button, not a shortcut into the code behind it. */
  const add = Array.from(document.querySelectorAll('#modalActions button'))
    .find((b) => b.textContent.trim() === 'Add');
  add.click();
  await new Promise((r) => setTimeout(r, 200));
  /* A second dialog appears only when the post has nowhere to print. Take the "Add it anyway". */
  const anyway = Array.from(document.querySelectorAll('#modalActions button'))
    .find((b) => b.textContent.trim() === 'Add it anyway');
  const warned = !!anyway;
  if (anyway) { anyway.click(); await new Promise((r) => setTimeout(r, 150)); }
  await opened;
  return { seen, warned };
}, { name, choose: choose || '' });

const printedText = (page) => page.evaluate(async () => new DOMParser().parseFromString(
  new TextDecoder().decode(
    (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
  'application/xml').documentElement.textContent);

exports.name = 'a post made on Posts is given somewhere to print before it exists';

exports.run = async (base, t) => {
  // ---- pointed at a box, and the deputy on it reaches the sheet --------------------------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const made = await addPostVia(page, 'Rover 4', 'Male Programming (F4)');

    t.soft(Array.isArray(made.seen) && made.seen.length > 2,
      'the dialog asks where the post prints, and lists the boxes that are free',
      JSON.stringify((made.seen || []).slice(0, 4)));
    t.soft((made.seen || []).some((o) => /Not on the form/.test(o)),
      'with a way to say it prints on its own path, for a hospital watch or an outside run');
    t.soft(!(made.seen || []).some((o) => /Control Center/.test(o)),
      'and the box that is already spoken for is not offered, so picking one cannot steal it',
      JSON.stringify((made.seen || []).filter((o) => /Control/.test(o))));
    t.soft(!made.warned, 'choosing a box is not second-guessed');

    // Put somebody on it and print.
    const sheet = await page.evaluate(async (d) => {
      const p = state.posts.find((x) => x.name === 'Rover 4');
      const dep = state.deputies.find((x) => x.name === 'MARLETTE');
      dayRecord(d, true).moves[dep.id] = p.id;
      renderAll();
      return new DOMParser().parseFromString(new TextDecoder().decode(
        (await unzipBytes((await buildAdminTemplateBytes()).buffer))['word/document.xml']),
        'application/xml').documentElement.textContent;
    }, DAY);
    /* Under the form's own label, not the post's name -- a link says whose deputies go in the
       box, it does not rename it (spec 35). What matters here is that the deputy is on the sheet
       at all, in the box that was chosen for them. */
    t.soft(/Male Programming \(F4\)[\s\S]*1\.\u00A0MARLETTE/.test(sheet),
      'the deputy put on the new post prints in the box it was pointed at -- which is the whole '
      + 'of what this is for');
    t.soft(!/Rover 4/.test(sheet),
      'and the box keeps the name the form gives it');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- nothing chosen, nothing matching: said out loud, not discovered on paper ----------------
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const made = await addPostVia(page, 'Zulu Watch Detail');
    t.soft(made.warned,
      'a post with no box and no name the form recognises is questioned before it is made, not '
      + 'left to be noticed on the printed sheet -- or not noticed');

    const exists = await page.evaluate(() => !!state.posts.find((p) => p.name === 'Zulu Watch Detail'));
    t.soft(exists,
      'and "add it anyway" still adds it, because the supervisor may well have a reason');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });

  // ---- a name the form already calls the same thing is left alone -----------------------------
  // The common case must not grow a question. Most posts are named after the box they print in.
  await withApp(base, { init: roster }, async (page, pageErrors) => {
    await page.evaluate((d) => { current.date = d; showTab('today'); renderAll(); }, DAY);
    const made = await addPostVia(page, 'Male Programming (F4)');
    t.soft(!made.warned,
      'a post named after a box the form already has is not questioned -- it will find its own '
      + 'way there, and asking would be noise on the ordinary case');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
