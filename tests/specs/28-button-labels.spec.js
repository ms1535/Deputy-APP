'use strict';
// "It works correctly it's just confusing. When it asks if there is anything else, your choice
//  is OK or Cancel -- if you're new you have no idea what you pick. Also when asking about a
//  fix that's already out there it asks if you want to send again with Confirm or Cancel. I
//  always think choosing cancel on something feels like you're going to exit the entire thing."
//
// That last sentence is the whole bug. "Cancel" does not mean "no" -- it means "get me out of
// all of this". So a question whose ordinary answer is no (is anything else out? -- no) shows
// its ordinary answer on a button that reads like abandoning the job, and a deputy who has
// just typed three faults in hesitates over the button that sends them.
//
// The fix is that both buttons say what they will do. Nobody should have to work out which of
// OK and Cancel maps onto which half of the sentence above them.

const { withApp } = require('../lib');

const seeded = (extra) => `
  localStorage.setItem('jail_inventory_done','skip');
  ${extra || ''}
`;

// Opens a modal without answering it, and reads the buttons off the screen.
const buttonsFor = (page, fn) => page.evaluate(async (src) => {
  const done = new Promise((res) => {
    const iv = setInterval(() => {
      const box = document.getElementById('modalOverlay');
      if (box && box.classList.contains('open')) {
        clearInterval(iv);
        const btns = Array.from(document.getElementById('modalActions').querySelectorAll('button'));
        res({
          title: document.getElementById('modalTitle').textContent,
          message: document.getElementById('modalMessage').textContent,
          labels: btns.map((b) => b.textContent),
        });
      }
    }, 15);
  });
  eval('(' + src + ')')();
  const out = await done;
  resolveModal(null);           // shut it again so the next one can open
  return out;
}, fn.toString());

exports.name = 'both buttons say what they will do';

exports.run = async (base, t) => {
  // ---- The two that were reported --------------------------------------------------------
  await withApp(base, { init: seeded() }, async (page, pageErrors) => {
    // "Is anything else out?" -- the one where Cancel is the ordinary answer. Walks the flow
    // with the prompts stubbed, so the only modal that actually opens is the one under test.
    const elseBox = await page.evaluate(async () => {
      const seen = [];
      const wait = () => new Promise((res) => {
        const iv = setInterval(() => {
          if (document.getElementById('modalOverlay').classList.contains('open')) {
            clearInterval(iv);
            res({
              title: document.getElementById('modalTitle').textContent,
              labels: Array.from(document.getElementById('modalActions').querySelectorAll('button'))
                .map((b) => b.textContent),
            });
          }
        }, 15);
      });
      let p = 0;
      const answers = ['4B', 'no dial tone'];
      appPrompt = async () => answers[p++];
      appSelect = async () => 'PHONE';
      appAlert = async () => {};
      handleViapathClick();
      for (let i = 0; i < 8; i++) {
        const box = await wait();
        seen.push(box);
        if (box.title === 'Anything Else Out?') { resolveModal(false); return box; }
        resolveModal(box.title === 'Viapath Repair' ? answers[p - 1] : true);
      }
      return { title: 'never got there', labels: seen.map((s) => s.title) };
    });

    t.soft(elseBox.title === 'Anything Else Out?', 'the anything-else question comes up',
      JSON.stringify(elseBox));
    t.soft(!elseBox.labels.includes('OK') && !elseBox.labels.includes('Cancel'),
      'and neither button says OK or Cancel', JSON.stringify(elseBox.labels));
    t.soft(elseBox.labels.some((l) => /Add another item/.test(l)),
      'one of them offers to add another', JSON.stringify(elseBox.labels));
    t.soft(elseBox.labels.some((l) => /that's everything/i.test(l)),
      "and the other says that's everything -- which is the ordinary answer, and used to be Cancel",
      JSON.stringify(elseBox.labels));

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The already-reported question, the other one named.
  await withApp(base, { init: seeded() }, async (page) => {
    await page.evaluate(async () => {
      viapathIssues = [{ id: 1, cell: '4B', place: '', item: 'PHONE', fault: 'no dial tone',
                         atMs: Date.now() - 3600000, ticket: '' }];
      saveViapath();
    });
    const already = await page.evaluate(async () => {
      const wait = () => new Promise((res) => {
        const iv = setInterval(() => {
          if (document.getElementById('modalOverlay').classList.contains('open')) {
            clearInterval(iv);
            res({
              title: document.getElementById('modalTitle').textContent,
              labels: Array.from(document.getElementById('modalActions').querySelectorAll('button'))
                .map((b) => b.textContent),
            });
          }
        }, 15);
      });
      appPrompt = async () => '4B';
      appSelect = async () => 'PHONE';
      appAlert = async () => {};
      handleViapathClick();
      for (let i = 0; i < 8; i++) {
        const b = await wait();
        if (b.title === 'Already Reported') { resolveModal(false); return b; }
        resolveModal(b.title === 'Viapath Repair' ? '4B' : false);
      }
      return { title: 'never got there', labels: [] };
    });
    t.soft(already.title === 'Already Reported', 'the already-reported question comes up',
      JSON.stringify(already));
    t.soft(!already.labels.includes('Confirm') && !already.labels.includes('Cancel'),
      'and it no longer says Confirm or Cancel', JSON.stringify(already.labels));
    t.soft(already.labels.some((l) => /Send a follow-up/.test(l)) &&
           already.labels.some((l) => /Leave it/.test(l)),
      'it says send a follow-up, or leave it alone', JSON.stringify(already.labels));
  });

  // ---- The default, for anything added later ------------------------------------------------
  // A confirm written without labels should still not say "OK" -- the question is a question,
  // so the answers are Yes and No rather than an instruction and an escape hatch.
  await withApp(base, { init: seeded() }, async (page) => {
    const plain = await buttonsFor(page, () => { appConfirm('Is the door shut?'); });
    t.soft(JSON.stringify(plain.labels) === '["No","Yes"]',
      'an unlabelled confirm answers Yes and No, never OK and Cancel',
      JSON.stringify(plain.labels));

    const danger = await buttonsFor(page, () => { appConfirm('Erase it all?', 'Careful', true); });
    t.soft(danger.labels.includes('No'), 'and a dangerous one still says No rather than Cancel',
      JSON.stringify(danger.labels));
  });

  // ---- Nothing left telling the deputy to read the buttons -----------------------------------
  // Several of these used to explain themselves in the message -- "OK -- this IS that round.
  // Cancel -- leave it running." That was a workaround for buttons that said nothing, and
  // leaving it in place now would contradict what the buttons say.
  await withApp(base, { init: seeded() }, async (page) => {
    const stray = await page.evaluate(() => {
      const src = Array.from(document.querySelectorAll('script'))
        .map((s) => s.textContent).join('\n');
      const hits = [];
      // Only inside what a modal shows: an "OK" in a comment or a variable name is fine.
      src.split('\n').forEach((line) => {
        if (/(^|[^\w])(OK|Cancel)\s*--/.test(line) && !/^\s*\/\//.test(line)) hits.push(line.trim());
      });
      return hits;
    });
    t.soft(stray.length === 0,
      'no modal still explains which button to press, now that the buttons say it',
      JSON.stringify(stray.slice(0, 3)));
  });

  // ---- Every confirm in the app --------------------------------------------------------------
  // The real guard. A confirm added later with no labels falls back to Yes/No, which is fine;
  // what must not come back is the pair that started this -- a question whose answer is an
  // instruction on one side and an exit on the other.
  await withApp(base, { init: seeded() }, async (page) => {
    const bare = await page.evaluate(() => {
      const src = Array.from(document.querySelectorAll('script'))
        .map((s) => s.textContent).join('\n');
      // The definition itself is allowed to mention them.
      const body = src.slice(src.indexOf('function appConfirm'));
      return /okText: 'OK'/.test(body.slice(0, 400));
    });
    t.soft(bare === false, 'appConfirm never falls back to an OK button');
  });
};
