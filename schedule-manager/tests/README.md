# Regression suite

```bash
node tests/run.js              # everything
node tests/run.js overtime     # only specs whose filename matches
APP_FILE=other.html node tests/run.js    # check somebody else's copy of the app
```

Exit code is non-zero if anything fails. 23 specs, about forty-five seconds.

Needs Playwright and a Chromium. It looks for Playwright as `playwright`, at
`/opt/node22/lib/node_modules/playwright`, then in `./node_modules`. If none of those exist:
`npm i -D playwright && npx playwright install chromium`.

## What's here

There is nothing to unit test — the app is one HTML file with no modules and no build step. So
every spec drives the real page in a real browser and asserts on what a supervisor would
actually see. Each spec gets a fresh browser context, so nothing leaks between them.

| Spec | Guards |
| --- | --- |
| `01-days-off-rotation` | The layer under everything: an `M/T` deputy is off Monday and Tuesday and back on Wednesday with nobody putting them back. The headcount that gets held against the paper. Somebody with no group set still shows up rather than vanishing. |
| `02-standing-fill` | A normal day requires **zero data entry** — everybody working is already in their own post. Looking at a day records nothing against it. |
| `03-move-is-one-day` | A move fills the post it is to and opens a gap at the post it is from, with the reason on both. Next day it is gone. One body holds one slot. |
| `04-leave-and-conflicts` | Leave takes people out and names itself as the reason on the post. Inclusive day counting. A move on top of leave is reported, never resolved silently. |
| `05-overtime-order` | Overtime is never offered on a deputy's own days off — only the companies either side and the overtime pool. Then fewest asked, then longest since asked. The used-up lock. Certified / Master Control block *with the reason shown*. |
| `06-realignment-paste` | The real sheet's shape: leading blank header cell, X for an open spot, two supervisors in one cell. A realignment keeps standing posts and certifications. Rubbish is refused, not half-read. |
| `07-leave-import` | Dates in all three forms a leave book holds them. Durations counted, not trusted. The same import twice does not double the book. An ambiguous surname is reported, never guessed. |
| `08-offline-and-boot` | No external requests in the file or from the running page. Every panel opens without throwing. The dated build marker agrees with itself. A fresh copy says what to do next. |
| `09-state-and-restore` | A saved state that parses but makes no sense is cleaned up rather than rendered as blank rows. A restore that runs out of room is rolled back whole. |
| `10-sheet-from-file` | The quarterly sheet loads out of the `.rtf`/`.docx` it lives in, without being pasted. The "Deputies On Duty" footer is not read as a row of deputies. A surname beginning with a rank is still a deputy. |
| `15-cover-days-and-reopen` | A deputy can hold a post on set weekdays — the arrangement where the regular holder is off M/T and the same person covers those two every week. It repeats, a daily move still beats it, and a cover day pointing at a deleted post is dropped. A post closed by a daily zero can be put back from either screen. |
| `13-mark-off-and-rollcall` | Marking somebody off writes the leave book's own code with the hours on it (SK8, FMV4), runs to the last day given, a part day leaves them on their post, and correcting one replaces it. Roll call prints by name on one page; neither printed sheet leaks into the other. |
| `12-place-and-print` | Press a name in the tray, press the post — the picked name is a different colour, only qualified posts offer to take them, and the placement is a one-day move. The lineup prints on a single sheet with the controls dropped and who is away kept. |
| `17-no-popup-storm` | Pressing every post on the board opens nothing. A short post only offers **Assign** when somebody working is actually free for it; otherwise it says "nobody free" on the post. A refusal appears as a notice that clears itself, never a dialog — and it still refuses. Removing a post is still a question, so it still asks. |
| `20-outside-runs` | A deputy out of the building at a time — court, a hospital, a transport. Only somebody certified for outside runs can be put on one. It rides alongside the post rather than emptying it, it is for one day like a move, half an entry is refused, roll call gathers them ahead of the names in the order they happen, and they reach the admin sheet under Outside Runs without being listed twice. |
| `21-control-center-and-order` | The Control Center certification is a tick on the post, not a reading of its name, so it holds whether the post is called Master Control, Control Center or anything else. Setting a post's print order inserts it there and renumbers the rest 1..n — no two posts share a number, and a number past the end means last. |
| `22-match-leave-book-names` | A leave-book spelling can be matched to a deputy by hand, once. Nothing is preselected, so the app still never guesses a name. The answer is kept, the same rows are read again without the file, a name settled as somebody else's stops being reported, and an alias to a deputy who has left is dropped. |
| `23-shared-master-safety` | Several supervisors, one shared file. The master is never overwritten when somebody else got there first — their revision survives and our changes are kept as a draft. And whatever happens to the share — moved, read-only, write failed — the work is still on this computer, which is what the offline banner has always promised. |
| `24-setup-check` | One page says whether this computer is ready — roster, Leave Book link, the permission the browser forgets on restart, unmatched names, sharing, saving — each with the button that fixes it. The daily screen counts what is outstanding and says the day still works. A failed save outranks it rather than stacking two banners. |
| `16-dialog-keyboard-and-ids` | A dialog can be answered without a mouse — Escape backs out **with the value every caller cancels on**, Tab stays inside it, Enter in a field saves, and focus goes back to the button they were on. An id that is not the shape this app writes is never loaded, because ids go into inline handlers. A backup from a newer build is refused rather than read and stripped. |
| `11-leave-book-calendar` | The leave book as a wall calendar: the month rollover (an August page opens in July), the hours in the tail of the code, mark-offs being absences, and "supervisors on-duty" never being imported as leave. A part day does not empty a post. A blank cell mid-column does not truncate the section. |

## Why these

Each one covers something that would be silent if it broke. The daily lineup looks plausible
whether or not the rotation is right; a supervisor cannot tell by looking that a post is short
because a name is in the wrong column. That is what the suite is for.

## Adding to it

Drop a `NN-name.spec.js` in `specs/`. A spec exports `name` and `run(base, t)`:

```js
const { withApp, seed, dayOf } = require('../lib');

exports.name = 'what a supervisor relies on';
exports.run = async (base, t) => {
  await withApp(base, {
    init: seed({
      posts: [{ name: 'E5', min: 1 }],
      deputies: [{ name: 'ALPHA', group: 'M/T', post: 'E5' }],
    }),
  }, async (page, pageErrors) => {
    const day = await dayOf(page, '2026-08-12');
    t.soft(day.working[0].post === 'E5', 'they stand in their own post with nobody placing them');
    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
```

`t.soft(cond, label, detail)` records a failure and carries on, so one spec reports everything
wrong at once. `t.ok` stops the spec there. `t.eq(actual, expected, label)` for exact values.

`seed(desc)` builds a whole state from a plain description — posts, deputies, days-off groups,
leave, moves and the overtime log — so a spec says *what the roster is* rather than how the app
stores it. `dayOf(page, date)` returns the app's own view of a day, which is what every screen
renders from.

`withApp(base, opts, fn)` opens the app and hands you the page plus a live array of page errors.
`opts.init` is a script string run before any app code. `opts.context` goes to `newContext`.

Write assertions about **what the supervisor sees** — the gap, the reason on the post, the order
of the overtime list. Not about how the code is arranged; that has to stay free to change.

## Dates used in specs

2026-08-10 is a Monday, through 2026-08-16 Sunday. Most specs use 2026-08-12, a Wednesday, when
the `T/W` and `W/R` groups are off.

## Checking work that was built somewhere else

```bash
node tests/intake.js path/to/their_schedule_manager.html
```

Reports the build on each side and **what the incoming file would remove**. Work on this app
arrives as a whole file rather than a branch, and a file built from an older base deletes
everything that landed in between without anybody noticing. Then:

```bash
cp their_file.html ./candidate.html && APP_FILE=candidate.html node tests/run.js
```

Build `.8` failed six checks that way, including the head-of-page week being dated 31 days late.

## Real names

Fixtures use invented names (`ALPHA`, `BRAVO`, `J MERIDIAN`). The real roster is not committed —
see AGENTS.md.
