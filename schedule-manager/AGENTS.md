# Working on this repo

Read this before changing anything. It is the shared brief for every agent and person working
here — Claude, Codex, whoever comes next.

## What this is

`schedule_manager.html` is a single-file, fully offline web app used by a shift supervisor at
the Franklin County Sheriff's Office to run the daily lineup: who is in the building, what post
they are on, where the holes are, and who gets called for the overtime.

It is a sibling of `post_monitor.html` in the Deputy APP repo and runs under the same
constraints, for the same reason:

- **It runs with the network unplugged.** One jail computer, locked-down browser, no CDN, no
  npm, no build step. Never add an external `<script>`, `<link>`, webfont URL, or `fetch`.
  There is a spec that fails if you do.
- **A bug here costs somebody a day off, or their overtime.** The daily lineup is what a
  supervisor works from and the overtime record is what answers "why did he get it and I
  didn't". When in doubt, fail loudly and keep the supervisor's data.

The `.xlsx` importer is written against the browser's own `DecompressionStream`. That is not
cleverness for its own sake — it is the only way to read a leave book on a machine that cannot
install a library.

## The model, which is the whole thing

Four layers, applied in this order:

```
days-off group  ->  leave book  ->  standing post  ->  today's move
```

1. **Days-off group.** The quarterly realignment puts everybody in a pair of days off — `M/T`,
   `T/W`, `W/R`, `R/F`, `F/S`, `S/S`, `S/M` — and they work the other five. This alone decides
   who is even in the building. `R` is Thursday.
2. **Leave book.** Takes people out of the days they would otherwise work.
3. **Standing post.** Whoever is left stands in their own post automatically. **A normal day
   must require zero data entry.** If that ever stops being true the app has become the
   data-entry job it exists to replace.
4. **Today's move.** The supervisor handles the exceptions only. A move is for **one day**.

`buildDay(date, shiftId)` is the only place these are combined, and every screen reads from it.
Put new logic there rather than working it out again in a renderer.

### Rules that are not negotiable

- **A move never carries forward.** Tomorrow everybody snaps back to their standing post unless
  moved again. There is deliberately no "move them until further notice" — that is what the
  standing assignment is for, and a temporary thing that never gets undone is how a roster
  stops matching the floor.
- **One body, one slot, one day.** A deputy already placed cannot be counted again to make a
  second post look covered. `usedUpOn(date)` is the lock.
- **A move on top of leave is never resolved silently.** It is reported as a conflict and left
  on the screen until a person settles it. Either reading could be the truth, and picking one
  quietly is how somebody gets marked present who is on holiday.
- **Nobody may be called in on their own day off to work any shift.** Confirmed by the office,
  not inferred. So overtime is offered only to the companies either side — who can hold over or
  come in early — plus anybody in the overtime pool. It also means a day off is *always* a day
  off: no screen may show somebody working one, and nothing should carry a run of days across
  one on the reasoning that they might have come in. Code that handles a case the rules forbid
  is worse than no code, because it reads as though the case is real.
- **A part day is four hours, or occasionally two for an appointment.** Eight or four covers
  nearly everything. The importer reads whatever the leave book writes, including the odd
  `SK1.5`, but the mark-off dialog offers 8, 4 and 2 — a longer list only makes the common
  choice take longer to find.
- **The app does not decide who gets overtime, and must never look as though it does.** It lists
  everybody who can be asked, by name. That is a list, not a running order.

  It used to rank them: fewest times asked, then longest since last asked. **The union does not
  allow overtime to be handed out on a record of who has worked more or been asked more**, so
  ranking by those counts was the app picking favourites on the office's behalf — in the one
  screen that gets read back in a grievance. Confirmed by the office, not inferred.

  The counts are still kept and still shown, labelled *record only*: who was asked and what they
  said, asked and took it or asked and turned it down. They decide nothing. **Do not sort the
  overtime list by them, or by anything else somebody could call a preference.**

  Somebody who cannot be asked is still shown *with the reason*, not dropped off the list —
  "why wasn't I called" has to have an answer you can put in front of the person asking.
- **A name is never guessed.** An import that cannot match a name to exactly one deputy reports
  it back. The wrong person marked off is worse than a name placed by hand.

  Reporting it is not enough on its own. On the real leave book that was **189 entries for
  deputies who are on the roster** — `ZALIPSKI` for ZALIPKSI thirty-six times, `OSBURN` for SGT.
  OSBORN twenty-five, `HARGER` and `THOMAS` where the book gives no initial — every one of them
  somebody shown at work on a day they are off, in a report that scrolled past once a week with
  nothing to press. `state.nameAliases` holds what a person has said: leave-book spelling to
  deputy id, or `'none'` for a name that belongs to another shift. `resolveName` reads it first.
  Nothing in the matching dialog is preselected — the matcher's opinion is a hint on the label,
  and the choice stays a person's.

### Overtime is four hours, not eight

A Company works the whole shift. The company before it can hold over for the first half, the
company after it can come in early for the second, and `allowedOvertimeHours` fixes which half an
adjacent deputy is allowed. Only the overtime pool chooses, because only they can work the lot.

**So a post is covered per half, not by headcount.** `byPost` counts each half separately:
`shortHalves` names the ones still open, `filled` is the smaller of the two, and `bodies` is the
headcount for display. Before this, one deputy from B Company accepting closed an eight-hour hole
and the first four hours went bare with the board calling it filled — every time, silently. The
hours were already stored on the `otLog` entry and already printed on the sheet, so the paperwork
was right and only the arithmetic was wrong; and the arithmetic is what a supervisor reads when
deciding whether they still need to ring somebody.

`partHalf` is set only when exactly one half is open, so `short 1 0700-1100` appears on a post
somebody is standing on, and a post nobody has touched stays plain `short 1` rather than being
described twice.

**An hours value that is not one of this shift's two halves covers the whole shift.** The pool can
work a full shift and a custom range is not something to guess at, so the restriction only ever
applies to a recognised half.

`otCandidates` blocks somebody whose only half is already covered, with the reason on the row —
the list still shows them, because "why wasn't I called" has to have an answer. Spec `34`.

### The folder names itself

The app may live in its own folder or in with the schedule, the Leave Book and the guide — the
folder scan ignores `.html` and `.pdf`, so nothing collides either way, and that is the office's
decision rather than ours.

So **do not hardcode a folder name in a message.** Three of them send somebody to go and fetch a
file — the out-of-date refusal, the newer-copy notice, and the Help panel — and all three used to
say "the Schedule App folder" because that is what it was called the week they were written. A
message naming a folder that does not exist is worse than a vague one: it sends somebody looking
for the wrong thing at the moment they are already stuck.

`scheduleFolderName()` returns whatever the folder was called when it was linked, and
"the shared schedule folder" before anything is linked. Use it. Spec `33`.

**The backup folder is the exception that must stay separate**, and on a machine that is not the
share. A backup kept beside the thing it is backing up goes down with it.

### Help has to work when nothing else does

The first thing somebody does with an app they have not seen is look for Help, and that is exactly
the moment when the least is set up. So `showHelp()` is a panel in the file: it opens on a bare
machine with no roster, no links and no guide anywhere near it.

**Do not turn it into a link to the PDF.** That button is dead the moment the guide is not sitting
beside the app — somebody copies the html on its own, renames the guide, or drops it on a desktop
without it — and a Help button that does nothing is worse than none, because whoever pressed it
had already decided they were stuck. Nothing can check the file is there first either: reading it
would be a `fetch`, which this app may never do, and a `file://` page would refuse anyway.

So the guide is a link **out of** the panel, and the panel says where the file should be. That
sentence is the answer somebody needs in the one case the app cannot detect.

The build marker is on the panel deliberately — it is the first thing anyone asks on the phone.
Spec `24`.

### The overtime project code

**Optional.** It is an accounting detail and often not known at the moment somebody says yes on
the phone. Refusing to record the overtime until it is turns a thirty-second job into a hunt
through a list, on the one screen a supervisor is using while somebody waits on the other end.

**Whether it prints is asked when printing, not when logging.** It used to be a checkbox in the
overtime dialog, which meant the answer was given days early by whoever logged the assignment and
could not be changed afterwards without deleting it and entering it again. `choosePrint` asks
once, only when the day actually has a code to print, and remembers the answer in
`OT_CODE_PRINT_KEY` — whoever wants the codes wants them every time.

Codes always render on screen, because it is the supervisor's own screen. `body.no-ot-codes`
hides them via `.ot-code` for the printed sheets, and the Word template reads `otCodesOnPrint`
directly since it is generated rather than printed from the page. `applyOtCodePrinting()` runs on
boot so the remembered answer is on the body before anything can print.

The per-entry `printProjectCode` field is kept only so a record written by an older build still
round-trips. Nothing writes it any more. Spec `05`.

### Eight-hour overtime, if the policy ever changes

Not allowed today, so not built. Written down because the shapes are specific and nobody will
remember them in six months.

The office has done it two ways. Times are for an A Company deputy whose own shift is 0700-1500,
with C Company on 2300-0700 before them and B Company on 1500-2300 after:

- **Split.** Four hours either side of their own shift — 0300-0700 covering the back half of C
  Company, their own 0700-1500, then 1500-1900 covering the front half of B Company. Two separate
  overtime assignments, on two different companies, on the same day.
- **Straight eight.** One eight-hour block covering the whole of the adjacent company's shift —
  2300-0700 on C Company — and then straight into their own 0700-1500.

Both are sixteen hours inside a sixteen-hour window, which is a question for whoever sets the
policy and not for this app to decide on its own.

**What already works.** An overtime entry stores its own hours, and `byPost` counts coverage per
half, so a straight eight needs nothing: an hours value that is not one of the shift's two halves
already counts as covering the whole shift. A split is simply two entries. The expensive part —
the half model — is done.

**What blocks it, both deliberate.** `logOT` refuses a second acceptance on a different shift
(`alreadyOnAnotherShift`), which is exactly the split case; and `allowedOvertimeHours` pins an
adjacent deputy to one half and renders the field read-only, which is what stops a straight eight.
Turning either on is small. Do not turn them on speculatively — the rules are the hard part, not
the code, and they have to come from admin and the union: whether a rest gap is required, whether
sixteen hours is capped, and whether a split is one entry in the record or two.

### Setting up a machine

Every supervisor's PC has to be set up on its own: the roster in, the Leave Book linked, and the
browser's file permission granted again after each restart. **Check this computer** on Settings
answers "is this machine ready" in sentences with the button that fixes each thing, and the daily
screen carries a count when something is outstanding.

Two of these cannot be removed, only made obvious, and it is worth knowing which:

- A browser will not hand a page a file without somebody clicking, so the link is per person, per
  machine, per browser profile. `syncLiveLeaveBook(false)` on boot deliberately never calls
  `requestPermission` — without a gesture it would fail anyway. It reports "Permission required"
  and offers the press instead.
- The permission does not survive a browser restart, so first thing each morning is one click.
  The check says so in those words, because a supervisor who is not told reads it as a fault.

**Every route out of an empty app goes to the same place.** Three things offer to fix a bare
machine — the `setupChecks()` roster row, the empty board in `renderToday`, and the blue Next-step
banner from `setupNextStep()`. They must all offer the folder. A supervisor who takes the button
in front of them and lands somewhere different from the one the guide describes concludes they
have done it wrong, and they are the least likely person to work out that both were fine. The
banner takes an optional `onclick` for exactly this; `goNextStep(tab)` stays the default.

**`showTab` is the only thing that moves the panes.** Nothing may set `current.tab` by hand.
`toggleSetupMode` did, so Return to Daily View changed the current tab without switching which
pane was hidden and left the realignment screen on screen — with the setup tabs hidden in daily
mode, so nothing obvious to press. Spec `24`.

**Nothing is reported before the thing it depends on exists.** A leave book read against a
company with no roster matches nobody, so every name in it is "unmatched" — 29 of them on C
Company in testing, with a **Match names** button opening 29 dropdowns whose only option was
*leave it unmatched for now*. A supervisor can work down every one and change nothing, and it
looks like real work, which makes it worse than the Leave Book row that had the same fault. The
row is gated on `rosterReady`, and `askMatchNames` guards itself as well because Settings can
reach it directly.

Nothing is lost by waiting: `importJakLeaveRows` **skips** a row it cannot resolve rather than
storing it with a dangling `deputyId`, and the rows stay in `lastLeaveImports`, so loading the
roster and pressing **Sync now** places them. Spec `24`.

**A ported call site must bring its helper's signature with it.** `hasRegularRoster()` took no
parameter while its one caller passed `current.shiftId`, so the answer was "does *any* company
have a roster" — and B Company was told *"The roster is loaded, 0 on the books for B Company"* as
soon as A Company was set up. An ignored argument is not an error, and the intake report compares
which functions exist rather than what they take, so this class of miss is invisible to both the
language and the tooling. When lifting a call site from another build, check what it calls.

**No function may be declared twice.** JavaScript takes the last one and says nothing, so a
botched merge leaves two copies in the file and every test still passes — until somebody edits
the first one and cannot work out why their change does nothing. Spec `08` reads the file and
counts them. It has caught a real one.

**A new setup step means a new row in `setupChecks()`.** Anything a machine needs that is not in
there is something a supervisor will find out about by pressing a button and watching nothing
happen.

**`setupChecks()` runs on every render, so it must not do real work.** It reads flags and cached
numbers only. The unmatched-name count is worked out once, inside `importJakLeaveRows`, from maps
it has already built — the first version counted it here by walking every row of the leave book
and resolving each name, which on the real book is 5,175 rows against 95 deputies: **330ms on
every click in the app**, for a number that only changes when an import runs. If a row needs
something expensive, count it where the data changes and cache it. Spec `24` fails if the check
gets slow again.

### One folder, granted once

A supervisor's wish, and most of it turns out to be buildable: *"I wish everything needed would go
into one folder and the master schedule wouldn't need to relink — it knows everything is together
in that folder."*

A directory handle carries its own permission and a file handle taken out of that directory
inherits it, so `linkScheduleFolder` collapses two setup steps into one and `useScheduleFolder`
makes a morning reconnect one press instead of one per linked thing. `reconnectMaster` tries the
folder before falling back to the file picker.

**It fills the existing links in; it does not replace them.** Everything downstream still reads
the `masterSchedule` handle and the leave-book keys exactly as before, so a supervisor already set
up the long way is untouched and every existing path keeps working. Do not "simplify" this by
making the folder the only route.

**Every other file is classified by what is in it, not what it is called.** `folderContents`
opens each office file and tries it as a leave book, then a realignment, then a seniority list;
whatever reads as none of the three lands in `otherSheets`, is left alone, and is counted in the
report. Names carry almost no information here — a folder holds last quarter's realignment, a
seniority list somebody dropped in, the book, and two spreadsheets about nothing. Guessing a
random sheet is a realignment would replace a company's days-off groups, which is the layer
everything else stands on.

**The scan is gated behind `inspectSetupFiles`, and must stay that way.** `linkScheduleFolder`
passes `true`; `useScheduleFolder` passes `false`. The real leave book is 5,175 rows, and a
reconnect that unzips and parses it before showing a board is a reconnect nobody presses twice.

**The first run offers the roster files in model order:** realignment, then seniority, then the
leave book. That is not presentation — it is the order the layers depend on each other in. Days
off decide who is in the building; a seniority list needs a roster to match names against; a
leave book needs names to attach leave to. An established roster is never replaced just because
a realignment happens to be sitting in the folder.

**A board with no roster is not shown.** Before a roster is loaded every post is short, so the
daily screen read "34 short" and listed dozens of empty posts — which looks like a catastrophe to
somebody opening the app for the first time, and is really just an empty app. `renderToday`
returns a set-up card instead, carrying the same one-folder button.

**A .json is only adopted as the master if it reads as one.** `findMasterInFolder` tries
`schedule-master.json` first, then every other `.json` in turn, and takes the first that
`readMasterPayload` accepts. A real folder has backups and stray files in it; adopting the wrong
one and then writing over it would cost a company its roster. The out-of-date error carries
`outOfDate` precisely so the scan can rethrow it instead of swallowing it as "not a master" —
otherwise the one real master in the folder reads as an empty folder, and the supervisor goes
looking for a missing file instead of at their own stale copy.

**Creating the master lives here.** An empty folder offers to write `schedule-master.json` from
the current state at revision 1. That replaces export-a-backup, find-it, move-it, rename-it,
link-it — five chances to leave the master where nobody else can see it.

**The morning press cannot be removed, only reduced to one.** A browser will not hand a page a
file off the disk without a gesture, and that rule is why this app is allowed on a jail computer
at all. Anything that claims to remove it is wrong. Spec `33`.

### The shared master file

Several supervisors, one file. Three rules, and spec `23` holds all of them:

- **A copy that is merely behind is told, and is not stopped.** The refusal above only fires when
  the *schema* changes, which is rare; most builds leave it alone, so an older copy reads and
  writes the shared schedule happily and nothing says a word. `buildIsNewerThanMine` compares the
  dated build stamp on the master against this one and raises a notice. It is deliberately not a
  block — an older build with the same schema is missing features, not dangerous, and stopping a
  shift's work over a build number would be worse than the drift. Being the *first* to upgrade is
  normal, so a newer copy reading an older master says nothing at all; a banner that appeared on
  every screen the day after an update would stop being read. Spec `23`.
- **An out-of-date copy refuses the shared file, and says which copy is out of date.**
  `validate()` returns null for a schema from the future, so a stale copy can never write
  everybody's schedule back downgraded. `readMasterPayload` checks the schema first and throws a
  message naming both builds, because the old wording — "Data validation failed" — sent a
  supervisor to inspect the shared file, which is the one thing that was fine. Supervisors keep
  the app on their own desktops, so copies drift by hand and this is ordinary rather than exotic.
- **The master is never overwritten by a copy that did not start from it.** The revision is
  checked before writing; if somebody else got there first the write is refused, their version
  is reloaded, and our blocked changes are kept as a local draft to re-apply.
- **Whatever happens to the share, the work stays on this computer.** Moved, renamed, read-only,
  write failed — every one of those paths calls `saveLocal()` before it gives up. It did not
  used to: three branches threw before writing anything, while the banner said "your recent
  changes are saved locally as an unsynced draft". A supervisor who worked a shift with the
  share offline and then closed the browser lost the lot.

If you add another way out of `saveStateToMaster()`, it saves locally first. The banner is a
promise the code has to keep.

**And the folder backup runs whether the master save worked or not.** `saveState()` used to chain
`saveStateToMaster()` into `queueAutoBackup()`, so a rejection skipped the backup on the way to
the catch. The days the share was unreachable were exactly the days the folder copy was the only
one off that machine, and it was the days it did not get written. A safety net may not fail
quietly along with the thing it is catching. Spec `25` holds it.

### What the three companies share, and what they do not

`state.groups` — the days-off rotations — is **shared by every company**. The per-shift numbers
hang off it in `slotsByShift`, keyed by shift id, and `groupCapacity(g, shiftId)` falls back to
`g.slots` when a shift has no entry of its own.

So anything that writes a group writes one shift's key, never the whole map. The realignment
import used to clear `slotsByShift` outright and set `g.slots` to the importing company's figure,
which meant A Company pasting its quarterly sheet re-capped B and C through the fallback, with
nothing on any screen to say it had happened. Spec `25` pins it.

### A realignment that has come due

An effective date in the future is the point of the realignment: it is finalized weeks out. Until
that date the deputy keeps their current `groupId` and the new one waits in `daysOffHistory`.

`buildDay` reads the history through `daysOffGroupId(dep, dateStr)`, so the daily lineup turns
over on the day by itself. **The setup screens do not** — the Roster dropdown, the realignment
tables, the weekly totals and the printed roster all read `dep.groupId` raw, and nothing moved it
when the date arrived. The quarter turned over, Today was right, and the Roster went on showing
last quarter for good.

`catchUpDaysOff(s)` runs at the end of `validate()`, so every load — local or master — writes the
group down once its date has passed, and renumbers `groupSlot` for any shift that moved. If you
add a screen that shows somebody's days off, read `daysOffGroupId` for a dated view and
`dep.groupId` for "now"; they are the same thing once the catch-up has run. Spec `25`.

**Nothing called from `validate()` may touch the global `state`.** Look at where it is called
from:

```js
state = validate(raw) || seedState();   // the right-hand side runs first
```

While `validate()` is running, `state` is either `null` — a cold start, the very first load on a
machine — or the **previous** schedule, on a master reload or a restore. The first version of
`catchUpDaysOff` went through `daysOffGroupId()` and `normalizeGroupSlots()`, which both reach for
the global. A saved roster with any realignment history threw on the way up and the supervisor got
a blank page; where it did not throw, it resolved group ids against the old schedule's groups and
renumbered the old roster while the incoming one went through untouched. Neither showed up in the
suite, because the spec called `validate()` from a page that had already booted.

So a helper in `validate()` reads and writes its argument, and `bySeniority`, `isDate`, `todayStr`
and the like — pure functions — and nothing else. If you need `group(id)`, build the lookup off
`s.groups` yourself. Spec `25` boots the app with history already in storage, which is the only
way to catch this.

### Each shift keeps its own

The leave book is linked **per shift**, the import record is kept per shift in `lastLeaveImports`,
and a name is matched against that shift's roster and no other — `resolveName(raw, shiftId)` and
`matchDeputy(raw, shiftId)` both take one.

That is not tidiness. Three companies share a jail and share surnames, so a book for A Company
that quietly matched somebody on C Company would take a deputy off a board they were never on. It
also makes the app learnable: a supervisor can be shown their own shift without any of it
depending on what the other two have done, and a beta that cannot corrupt another shift's data is
a far easier thing to hand out.

`shiftId` is optional and an empty one means "look everywhere", which is what the by-hand import
path passes. Every other caller names a shift. If you add one, name the shift.

Spec `30`.

### Two sheets describe the shift, and neither replaces the other

The **quarterly realignment** says which days-off column somebody is in and what post they stand.
The **seniority list** says what order they are in, what their badge number is, and what they are
actually called. Both are imported; neither is a substitute for the other.

Order is not decoration. It decides who picks their days off first, which is a union matter, and
before `parseSeniority` it came from whatever order names happened to be pasted in.

**New people arrive on the seniority list first.** Somebody starting on Monday is on it and will
not be on a realignment sheet until the next quarter, so the import can **add**, not only reorder
— and what it cannot know is their days off. They come in with no group, and both the import
report and the Roster tab say so, because a deputy with no group counts as working every day and
would quietly make the board wrong.

**A deputy can only be claimed once.** The real list holds `FIELDS, XAVIER` and `FIELDS, BRAD`; a
roster carrying one bare `FIELDS` matched both, and whoever came second won — one of them took the
other's badge, rank and place in the order, and the one who lost was never added at all. Both now
come back unsettled with the two names shown, and a person decides. Spec `29`.

**A shell from an earlier import is merged into the established record, not left beside it.** An
import can leave a clean full-name record next to an established misspelled one. The established
record survives, because leave, days off and the OT log all hang off its id and the clean one is
empty by definition; `purgeDeputyIds` then clears the shell out of every place an id can hide —
leave, OT log, aliases, trainer links, and every per-day map including supervisor assignments. It
only fires when the match has **no operational history at all**, the **badge agrees exactly**, the
**first name agrees**, and there is **exactly one** nearby established record. Four conditions,
because the failure here deletes somebody. Spec `30`.

The list also carries **first names**, which the realignment does not, and in the same
`LAST, FIRST` form the eDocs export uses. That is what tells the two Hargers apart in both.

**POTC on the title is the outside-run certification** — `certified`, the flag that decides who
can take a hospital watch or a transport. Two traps, both in `certifiedFromTitle`:

- **`NON POTC` contains `POTC`.** The obvious test certifies the 34 people on the real list who
  are explicitly not. NON is checked first.
- **A title that says neither leaves the deputy alone.** 24 of the real 93 say only `DEPUTY 1` or
  `DEPUTY 2`. Writing `false` over those would strip a certification somebody set by hand, and the
  deputy would stop being offered runs with nothing on any screen to say why. `certifiedFromTitle`
  returns `null` for those and nothing is written.

### eDocs, and what its statuses do not tell you

eDocs is where a deputy actually files for a day off. It cannot be linked to and it cannot be
read, but `Reports > Calendar List` **exports** — one row per request, with the employee, the
dates, the type, the hours, and the company as a shift number (1 = A, 2 = B, 3 = C).

`readEdocsCalendar` reads it. Two things about that reader are deliberate and must not be
"tidied":

**The name is passed through exactly as eDocs writes it.** `HARGER, STEPHEN` — no normalising.
`nameKey` already splits `LAST, FIRST`, and the first name is the only thing that tells the two
Hargers apart. Converting it to `S HARGER` on the way in throws away the very thing that does the
work.

**None of eDocs' statuses mean "this person is off."** They describe where the paperwork sits:
`InProgress` is nobody has actioned it yet and it may come back denied; `Recommended` is on its
way to payroll; `Scheduled` is training. Approval happens *late* — in a real 90-day pull, every
past request was Recommended and every future one InProgress. So only Recommended and Scheduled
are read in, and what was left out is counted and reported. Do not be tempted to count
`InProgress` because the list looks thin: that stands down a deputy who is coming to work.

Hours is the **total for the request**, not a daily figure — 40 hours across a seven-day span,
because the span runs through the person's days off. Only a single-day request has a meaningful
daily figure, which is where the half-days live; a range is a full shift a day.

**A refresh replaces the span it covers, and not a day more.** `importJakLeaveRows` works out the
window from the rows it was given and only clears existing leave inside it. The export is ninety
days; without this, every morning's refresh would take the year's history with it and say nothing.
Spec `28`.

**The pull has no stable name, so the link does not depend on one.** eDocs writes the window into
the filename — `Calendar_List_82126__111526.xlsx` — so tomorrow's pull is a different file and a
link made to an exact name is stale by morning. That is the point at which somebody stops linking
it and goes back to importing by hand every day, which is the whole thing this was meant to
remove. `linkedFileStem` drops everything from the first digit onward and `pickLinkedWorkbook`
reads the newest file in the linked folder that reduces to the same stem.

The matching is deliberately symmetric — a candidate must reduce to the stem too, not merely start
with it. `Aco 90 day.xlsx` reduces to `Aco`; `Aco Leave Book.xlsx` reduces to itself, so a folder
linked to one can never quietly start reading the other. A name with no moving part reduces to
itself and behaves exactly as it always did. When nothing matches, the exact stored name is asked
for so the error is the honest `NotFoundError` rather than a silently wrong workbook. Spec `31`.

The app still cannot reach eDocs, and must not try. Somebody presses Export; everything after that
is ours.

### The roll call sheet accounts for the whole roster

Roll call is the one place with no computer and no second sheet. A deputy who turns up and was not
read out is a question the supervisor cannot answer standing there, and there are only three
possible answers: they are on leave, their rotation has them off, or they are not on this roster at
all — a transfer, somebody loaned in, or a starter nobody has added.

Only the first was ever printed. So the foot of the sheet now names **every** deputy on the
company's roster in one of the first two states, plus what is still short. That is what makes the
third answer usable: a name that is neither read out nor at the foot means one thing, and it means
it reliably.

Do not "tidy" this by dropping the zero cases. `On days off (0): nobody` and
`Still open (0): nothing — every post is at its minimum` are load-bearing: a blank line reads as a
printing fault, and a covered board is itself the answer to "where do I put these two". Keep the
short-post list whole rather than capping it with a "+N more" — it is standing in for the post
list the supervisor does not have with them, and the truncated part is the part they need. Spec
`32`.

### The leave book, old and new

Two shapes, and `readAnyLeaveBook()` tries the new one first.

**The new book** keeps a `LEAVE RECORDS` sheet: one row per record, with `EMPLOYEE NAME`,
`CATEGORY`, `LEAVE CODE`, `HOURS/DAY`, `START DATE`, `END DATE`. A run of days is one row, and
`readLeaveRecordsBook` spreads it into a day at a time because everything downstream asks what is
true on one date. Its four categories — REQUESTED LEAVE, DISCRETIONARY, SUPERVISOR LEAVE, MARK-OFF
— are the same words the old book used as section headings, so `leaveSectionKind` already knows
them.

Columns are found **by heading**, not by position, so a column can be inserted without the reader
silently reading the wrong one. The sheet is expected to be **hidden**: the supervisors are meant
to see three tabs and not the four doing the arithmetic. Hiding is a display setting and the rows
are still in the file.

**The old book** is a month per sheet drawn as a calendar — week bands across the page, a day
number over each column, names underneath — and `readJakLeaveBook` has to work out which month a
band belongs to when a week straddles the end of one. That inference is the most fragile thing in
the import and it is the reason the new shape exists. Keep it working until the changeover is
finished, then it can go.

Both are pinned by spec `27`. **Never commit a real leave book**, in either shape — the fixtures
are built in the spec from invented names.

### The Control Center

The office calls it the **Control Center**; older paperwork says Master Control, and the admin
form lists both for the same block. Only a deputy certified for it can work it.

That requirement is a **tick on the post** (`controlOnly`), seeded from the name for setups that
predate the tick. It used to be read off the post's name and matched only the spelling "Master
Control", so renaming the post to what the office actually calls it silently removed the
requirement — anybody could be put in there and nothing said otherwise. Nothing had been deleted;
it had stopped matching, which is worse, because a missing tick is visible on screen and a rule
that quietly stopped applying is not.

**Do not infer a rule from a name a user can edit.** If a post has to behave a certain way, that
belongs on the post where somebody can see it and change it.

### What the Today board says, and what it stays quiet about

The board is read standing up by somebody after two things: **who is not where they should be**,
and **who can be sent out of the building**. Everything else on the row is background.

So the **Status** column carries the exceptions only — trainee, overtime, called in, moved,
supervisor — and is **empty** for a deputy standing in their own post. It used to print `regular`
against every one of them, sixteen on a normal day, so the two rows that mattered had to be picked
out of a column of noise saying nothing. Same on the post tiles. If you add a state to that column,
ask first whether its absence already says it.

**Certification is on the roll call sheet and not on the screen.** On screen the **Outside run**
button already answers it — it only appears for a certified deputy — so a word beside the name was
a filter made visible for its own sake, landing at a different spot on every row depending on how
long the name was. Buttons do not print, and the sheet read out in front of the shift is the one
place with no button, so the marker lives on the roll call line, inside `.rc-name` — a fixed-width
column, so it lands in the same place on every line and the post column does not shuffle along for
the people who have it.

**Know which sheet you are adding to.** Two come off the Today screen and they print from different
markup: the wall sheet is the `.posts` tiles, and `#pane-today .tablewrap` is `display:none` in
print — so anything added to the day table never reaches paper at all. The roll call sheet is built
separately in its own `.rollcall` block, which is `display:none` on screen and revealed by
`body.mode-rollcall`. A marker was once put on the day table and a spec passed it, because a span's
own computed `display` still reads `inline` inside a hidden ancestor. Assert on the block that
prints, not on a style property that does not inherit.

A name and its tags are one thing: the cell is `.namecell` and it is `white-space:nowrap`. They
used to be separated by a plain space, so the cell broke between them whenever the column got
tight and one deputy in the list wore their tag underneath while everybody else wore it alongside.
Spec `26`.

### Print order

The number beside a post is a **position**, not a label. Setting one inserts the post there and
renumbers the whole list 1..n for that shift. It used to write the number and nothing else, so
two posts could both be 33; the tie fell to alphabetical order, and the printed sheet came out in
an order nobody chose while the screen showed numbers that were not true.

### Outside runs

A deputy can be sent out of the building at a time — court, a hospital, a prison transport. It
hangs off the day beside the move, and it follows the same rules as everything else here:

- **Only somebody certified for outside runs can be put on one.** The same clearance the outside
  posts are already under, so there is one answer to "can he go", not two.

- **It does not empty the post.** They still hold it, the way part-day leave leaves them on it. A
  body out for an hour has not vacated a post, and a board that starts reporting a gap for it
  sends somebody chasing overtime that is not needed.
- **It is for one day.** A standing weekly commitment is a cover day on the roster, not something
  retyped every morning.

Roll call gathers them ahead of the names, in the order they happen. That is the point of the
feature: read down a roster sorted by surname and a 9am court run is buried under whichever
letter the name starts with. They also fill the **Outside Runs** block on the admin Word sheet,
alongside whoever holds an outside post all day, with nobody listed twice.

### The admin Word form clips what it is given

Everything below the header rows sits on **exact** line spacing, which does not grow to fit its
text — whatever does not fit inside the line is cut off, top and bottom. Several cells in the
issued form carry no size of their own, so filled text landed at the document default and came
out with the tops of capitals and the tails of g, y and p shaved off. `setWordCell` now pins
anything it writes to 7pt or smaller, and spec `18` fails if a run carrying text escapes that.

Do not fix this by restyling the form. Every package part except `word/document.xml` has to pass
through byte-for-byte, and that is also specced.

## Branches

| Branch | Whose |
| --- | --- |
| `main` | Where finished builds land. Don't develop on it — merge into it. |
| `claude/…` | Claude |

**Merge every finished build into `main`, without being asked.** Michael asked for this, and
the reason is the failure it prevents: he and Codex both work from copies on a desktop, and
twice now a build has been handed over that was made from an older base and silently deleted
everything that landed in between. `main` is the one place that is always the newest thing, so
there is somewhere to start from that is not somebody's Downloads folder. Develop on your own
branch, run the suite, then merge it in and push both.

There is a hook that enforces this. Turn it on once per clone:

```bash
git config core.hooksPath .githooks
```

It refuses an ordinary commit made while `main` is checked out, and lets merge commits through
— merging into `main` is what `main` is for. It exists because saying it was not enough: the
rule was broken by accident three times in one week, and each recovery was a `reset --hard`
that came one reflog lookup away from throwing the work out.

**Always start from `origin/main`.** A whole-file replacement built on an older copy silently
reverts everything that landed in between, and nobody reads a diff that size.

```bash
git fetch origin main
git checkout -B <your-branch> origin/main
```

## Before you push

```bash
node schedule-manager/tests/run.js
```

All specs must pass. The suite drives the real page in a real browser and asserts on what a
supervisor would see.

- Fixed a bug? **Add a spec for it in the same commit.** That is how it stays fixed.
- A spec fails and you believe the new behaviour is right? Change the spec in the same commit
  and say why in the message. Never delete a spec to make a run go green.

Needs Playwright and a Chromium. It looks for `playwright`, then
`/opt/node22/lib/node_modules/playwright`, then `./node_modules`.

See `tests/README.md` for how the suite is laid out.

## If work arrives as a file rather than a branch

Someone working from a copy on their desktop will hand you a whole `schedule_manager.html`. A
diff of a 130KB single-file app is not something anybody reads, so don't pretend to. Run this
first:

```bash
node tests/intake.js path/to/their_schedule_manager.html
```

It reports the build on each side and, more importantly, **what the incoming file would
remove** — every function and element id that exists here and not there. Each of those is
either a deliberate removal or a silent revert, and they have to be told apart one at a time.

Then run the suite against the file itself:

```bash
cp their_file.html ./candidate.html
APP_FILE=candidate.html node tests/run.js
```

**Take the parts that are good. Don't take the file.**

This has already happened once. Build `.8` arrived built on a base from before the leave-book
work. It added things worth keeping — the real JAK post list, the certified / Master Control
flags, the overtime pool, the shift buttons — and silently took out the month rollover, the
hours in the leave codes, the whole mark-off section, the name classification and the header
build marker. Nothing about the file said which parts were which; the intake report and the
suite did. The rollover alone had the head-of-page week dated 31 days late, onto days that
then read as fully staffed.

## Committing and pushing — do it without being asked

**This is standing authorisation. Michael does not want to ask for it every time, and should
not have to.**

Fetch and branch at the start of a session. When a piece of work is finished — tests green,
build marker bumped — commit it and push it to your own branch, without waiting to be told.
Never leave finished work sitting in the working tree at the end of a turn: this repo is
checked out in a container that gets reclaimed, and anything unpushed is simply gone.

- Commit in real pieces, one concern each, with a message that says **why**.
- Push your own branch, then merge it into `main` and push that too.
- **Do not open a pull request unless you are asked to.** The merge is the delivery.
- Red tests are not something to commit around. Fix it, or say plainly that it is broken.

Stop and ask before anything that destroys work that is not yours — a force push, a hard reset
over somebody else's commits, deleting a branch.

## Build numbers

The marker is `Build 2026-08-08.N`. It is the `BUILD` constant at the top of the script — one
place to edit — and it is rendered into three places the supervisor can actually read: the
header, the page footer, and the "This copy" panel under Settings. Spec `08` checks all three
show it and that they agree, so a change that hard-codes one of them fails.

The header one is not decoration. A supervisor reported a button missing that had shipped days
earlier; they were running an old copy off their desktop, and an old copy looks exactly like a
broken new one. The version has to be readable without scrolling anywhere or opening anything.

Bump `N` by one for every change that reaches `main`. Keep the dated form: `Build 12` on its own
cannot tell anyone which copy is sitting on the share, and that is the first question when
somebody rings up about the app.

## Real names

**The roster is not committed to this repo.** The quarterly realignment sheet is real personnel
data — names plus the exact days each person is away from home — and it does not belong in git
just because it is convenient. It goes in through *Realignment → Paste the sheet in*, on the
machine that needs it.

Test fixtures use invented names (`ALPHA`, `BRAVO`, `J MERIDIAN`). Keep it that way. If you need
to check a change against the real sheet, do it locally and do not commit the file.

## Dialogs are for questions

A dialog stops everything until somebody dismisses it, so it has to be worth stopping for.

- **"You cannot do that" is not a question.** A refusal — the post is full, they are not trained
  for it, they are off today — goes through `notice(msg)`, which says it on screen and takes
  itself away. `alertBox` is only for something that genuinely has to be read and acknowledged:
  a file that would not import, a save that failed.
- **Do not offer a control that can only refuse.** Work out at render time whether the thing can
  succeed, and if it cannot, say why in place instead of putting a button there.

This is not a style preference. The daily board used to put an **Assign** button on every short
post and answer the press with a box saying "Nobody available" — and on a normal day nobody is
free, because everybody working is already in their own post. So that was every short post on the
board, and working down the gaps, which is the entire job, meant dismissing a dialog at each one.
Spec `17` keeps it that way: pressing every post on the board has to open nothing.

## House style

- Comments explain **why**, especially when the obvious approach was wrong. Several comments in
  the file record a bug that was fixed the wrong way first — leave those in.
- Write for the supervisor. Buttons say what will happen in plain words: "Took it", "Passed",
  "Call in", not "Accept" and "Decline". Michael's brief for the sibling app applies here too:
  *"I just want it to work, easy and simple, my coworkers aren't the brightest with tech."*
- Match the surrounding code. No frameworks, no build tooling, no reformatting of untouched
  regions.
