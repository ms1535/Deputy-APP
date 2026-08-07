# Regression suite

```bash
node tests/run.js              # everything
node tests/run.js restore      # only specs whose filename matches
APP_FILE=other.html node tests/run.js    # check somebody else's copy of the app
```

Exit code is non-zero if anything fails. 27 specs, about two and a half minutes.

Needs Playwright and a Chromium. It looks for Playwright as `playwright`, at
`/opt/node22/lib/node_modules/playwright`, then in `./node_modules`. If none of those exist:
`npm i -D playwright && npx playwright install chromium`.

## What's here

There is nothing to unit test — the app is one 3.8MB HTML file with no modules and no build
step. So every spec drives the real page in a real browser and asserts on what a deputy would
actually see. Each spec gets a fresh browser context, so nothing leaks between them.

| Spec | Guards |
| --- | --- |
| `01-restore-rollback` | A restore that runs out of browser storage puts the shift back exactly as it was, instead of leaving a half-restored workspace. |
| `02-state-validation` | A saved state that parses but makes no sense — a round running with no start time — can't break the clock or freeze the button. |
| `03-round-and-inventory` | The post-inventory offer is answered before the round is stamped; a shift that opens with a tray pass still records the tray pass. |
| `04-file-destinations` | The three unit sheets go to the linked folder, county forms to `Completed Forms`, nothing silently falls back to a browser download. |
| `05-overdue-alarm` | The overdue cue is still visible when the OS asks for reduced motion — static red rather than a frozen animation. |
| `06-shift-log-wording` | A standard shift reads correctly in the log: beginning and final counts with numbers, the tray pass naming the floor cards and second head count, the trays and trash coming back. |
| `07-accessibility` | Sections open from the keyboard, touch targets are thumb-sized on a phone, pinch-zoom isn't blocked, no row runs off the edge. |
| `08-offline-and-boot` | No external requests anywhere in the file, every panel opens without throwing, the dated build marker is present. |

Specs `09` upward were each written alongside the change they guard; the file name says what
it covers and the comment at the top of it says why, in the words it was asked for.

## Why these

Every one of them covers something that has already broken, most of it more than once. Six of
the first eight fail on a copy of the app that was edited from an older base — including both
of the data-loss bugs. That is the point: the suite is what notices when work is silently undone.

## Checking work that was built somewhere else

```bash
node tests/intake.js path/to/their_post_monitor.html
```

Reports the build number on each side and, more importantly, **what the incoming file would
remove**: every function, element id and storage key present here and missing there. That is the
failure this repo keeps hitting — a whole-file copy built from an older base deletes everything
that landed in between, and nobody reads a 3.8MB diff to notice.

On the copy that came back edited from an older base it names 46 of them, including
`replaceAppStorage`, `finiteOrNull` and `dateOrNull` — the two data-loss fixes. Exits non-zero
when there is anything to look at.

Then run the suite against the file itself: `APP_FILE=candidate.html node tests/run.js`
(copy it into the repo root first — the test server serves from there).

## Adding to it

Drop a `NN-name.spec.js` in `specs/`. A spec exports `name` and `run(base, t)`:

```js
const { withApp } = require('../lib');

exports.name = 'what a deputy relies on';
exports.run = async (base, t) => {
  await withApp(base, {}, async (page, pageErrors) => {
    await page.click('#masterBtn');
    t.soft(await page.evaluate(() => isOnRound), 'pressing the button starts a round');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
```

`t.soft(cond, label, detail)` records a failure and carries on, so one spec reports everything
wrong at once. `t.ok` stops the spec there. `t.eq(actual, expected, label)` for exact values.

`withApp(base, opts, fn)` opens the app and hands you the page plus a live array of page errors.
`opts.init` is a script string run before any app code — that's how you seed `localStorage`.
`opts.context` goes to `newContext` (`reducedMotion`, `hasTouch`, …), `opts.viewport` to the
page.

Other helpers in `lib.js`: `autoAnswer('ok'|'cancel')` to answer modals automatically,
`FAKE_SHARE` and `linkFakeShare(page)` to give the app a stand-in for the folder on the share so
you can assert where a file landed.

Write assertions about **what the deputy sees** — the log line, the button label, where the file
went. Not about how the code is arranged; that has to stay free to change.
