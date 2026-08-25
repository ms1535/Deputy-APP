# Working on this app

Read this before changing anything. It is the shared brief for every agent and person working
here — Claude, Codex, whoever comes next.

## What this is

`payroll_tracker.html` is a single-file, fully offline web app used by a deputy at the Franklin
County Sheriff's Office to work out what their check will be before it arrives, track vacation
and sick, and check the county's advice against the same arithmetic when it turns up.

It is a sibling of `post_monitor.html` and `schedule-manager/schedule_manager.html` in the Deputy
APP repo and runs under the same constraints, for the same reason:

- **It runs with the network unplugged.** One computer, a locked-down browser, no CDN, no npm,
  no build step. Never add an external `<script>`, `<link>`, webfont URL, or `fetch`. There is a
  spec that fails if you do.

  This bites harder here than anywhere else in the repo, because the thing being read is a PDF.
  Reaching for a PDF library is the obvious move and it is the one move that cannot be made. The
  reader is written against the browser's own `DecompressionStream`, same as the Schedule
  Manager's `.xlsx` importer.
- **A bug here is somebody's money.** A wrong rule is a check estimate that looks entirely
  plausible and is two hundred dollars out, and nobody finds out until payday. A wrong accrual is
  a vacation balance you do not have, and you find out when you book the week off. When in doubt,
  fail loudly and keep the deputy's data.

## The rule that decides everything: it must match the advices

Every number in sections 3 and 4 of the app — the federal table, the Ohio table, every deduction
base and rate — exists **only** because it reproduces five real 2026 advices to the penny.
`tests/specs/04-the-check-matches-my-stubs.spec.js` is that claim, written down.

**If you change a tax table, a base, or a rate, that spec is the argument.** It passing is what
makes the change right; it failing is what makes it wrong. Do not reason about what a rate
"should" be — run it.

The app re-checks itself the same way at runtime, against whatever advices the deputy has loaded
(**Pay stubs → the arithmetic was checked against N advices**). That screen going red is the app
telling on itself, and it must stay that way. **Never fit a rule to make a comparison agree.** A
rule that is wrong has to read as wrong.

### The rules are checked on the advice's gross, never on the sheet

`compareStub` answers two questions and keeps them apart, because they have different answers and
mixing them makes both useless:

| | compared against | `compareStub` field |
| --- | --- | --- |
| *Did they pay me for my hours?* | your sheet | `hoursMatch` / `hoursOff` |
| *Is the arithmetic right?* | the advice's own gross, via `periodFromStub` | `exact` / `ruleOff` |

Run the deduction rules against `buildPeriod()` and a fortnight nobody has filled in reports every
tax line as hundreds of dollars wrong — an alarm that fires on an empty timesheet is an alarm
nobody reads, and then the one that matters gets ignored too. `exact` must stay a claim about the
rules alone. `09-checking-itself-against-advices` holds both halves of that, including the case
where a rule really is wrong and still has to be caught.

### Things that are true and look like mistakes

Leave these alone unless a stub says otherwise. Each one has a comment in the file saying so.

- **Overtime is 1.5 × the FLSA regular rate, not 1.5 × base.** $54.12 against a $53.78 base.
  Longevity and anything else non-discretionary is folded in before time-and-a-half is worked
  out. "Simplifying" this under-reports every overtime check.
- **Ohio takes $520 an exemption**, not the $650 in the booklet. That is what reproduces all five
  advices in both the 4% and the 5% band. It is fitted, which is why it is editable in Setup.
- **The school district line carries a −$0.245 offset.** Round it to a whole cent and two of the
  five advices land on an exact half cent and round the wrong way.
- **A rate is rounded to whole cents *before* it is multiplied by the hours.** That is the order
  the county's system uses and the rate it prints.
- **Non-cash money is in the gross and in the tax bases, and then comes straight back off the
  net.** It is not in OPERS.

## The other rules

- **A day nobody has touched holds no record at all.** It is the days-off group speaking, not a
  stored eight hours. This is what lets a realignment correct a whole fortnight at once. If the
  app ever writes eight hours onto a day just to show eight hours, that breaks.
- **Overtime goes on top of a shift; leave comes off it.** 8 REG + 4 OT is twelve hours.
  8 VAC on a work day is eight hours, not sixteen. Getting this backwards is the plausible-looking
  disaster described above, and it is a spec.
- **A one-off is not a rule.** Something that came out of one check — the advice's `(More)` line,
  a uniform charge — goes in `state.periodAdjust` against that period. Never turn it into a
  standing deduction, and never widen a rule to swallow it.
- **The opening balance is the line the app does not go behind.** Everything before it is
  payroll's record. Asking for a balance before it returns the opening balance, not an invention.
- **Damaged saved data is kept, not overwritten.** Under a second key, with the app still
  starting, so the deputy can reach the restore. Losing a year of hours to a tidy-up is worse
  than any error message.

## Reading an advice

`parseStub` reads the form's own heading row and files every cell under the heading its midpoint
is nearest. **Do not replace that with hard-coded x positions**, and do not assume a character
width — on this form a digit advances 3.3 points and a capital 5.7, so any single width either
welds two columns together or tears a word in half. What is constant is that inside a cell the
next run starts where the last one ended, so cells are split on **advance per character**.

Two things about the county's generator that will waste your afternoon if you do not know them:

- It prints `FED TAX` as two positioned runs with **no space character anywhere**, while
  `MEDICARE TX` a line below does have real spaces. Codes are therefore matched with every space
  removed, on both sides. See `CODE_ALIASES`.
- It emits byte `0x80` where a space belongs in the headings — and `TextDecoder('latin1')` is an
  alias for windows-1252, which turns that into a euro sign. The app decodes bytes itself.

The test fixture is **generated** (`tests/fixtures/make-advice.js`), not a copy of a real advice.
A real one carries a home address, a bank routing number and a year of somebody's earnings, and a
fixture ends up on every machine that ever clones this repo. Keep it that way. If you change the
reader, run it against real advices by hand as well — the fixture cannot cover everything a real
form does, and it did not: the two bugs above were both found that way.

## Before you push

```bash
node tests/run.js
```

All specs must pass. The suite drives the real page in a real browser and asserts on what a
deputy would see.

- Fixed a bug? **Add a spec for it in the same commit.** That is how it stays fixed.
- A spec fails and you believe the new behaviour is right? Change the spec in the same commit and
  say why in the message. Never delete a spec to make a run go green.
- Checking someone else's copy: `APP_FILE=their.html node tests/run.js`.

## Build numbers

The marker is `Build 2026-08-25.N` and it appears in **two** places that must agree:

- `payroll_tracker.html` — the `BUILD` constant, which fills the header
- `payroll_tracker_guide.html` — the subtitle under the title

Bump `N` by one for every change that reaches `main`. Keep the dated form: `Build 12` on its own
cannot tell anyone which copy is sitting on the share, and that is the first question when
somebody rings up about the app.

`payroll_tracker_guide.html` is the printed quick-reference. If a change alters what the deputy
sees or presses, update the guide in the same commit.

## House style

- Comments explain **why**, especially where the obvious approach was wrong. Several comments in
  this file record exactly that — leave them in.
- Write for the deputy. Say what will happen in plain words. Michael's brief: *"I just want it to
  work, easy and simple, my coworkers aren't the brightest with tech."*
- Money is counted in whole cents inside the engine and turned back into dollars only at the
  edge. Payroll adds up twenty-odd lines and then compares them against a stub to the penny;
  floating-point dollars put you a cent out often enough to make the comparison useless.
- Dates are `YYYY-MM-DD` strings and never `Date` objects in the model. A period boundary read
  out of a `Date` in local time lands on the wrong day west of UTC, and the whole app hangs off
  which period a shift falls in.
- Match the surrounding code. No frameworks, no build tooling, no reformatting of untouched
  regions.

## Branches

Start from `origin/main`, never from an older copy of the file.

```bash
git fetch origin main
git checkout -B <your-branch> origin/main
```

Push to your own branch. Never to `main`, and no pull request unless you are asked for one.
