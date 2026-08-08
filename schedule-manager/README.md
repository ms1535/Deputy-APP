# Shift Schedule Manager

A single-file, fully offline app for running the daily lineup on a corrections shift: who is in
the building, what post they are on, where the holes are, and who gets called for the overtime.

Open `schedule_manager.html` in a browser. There is nothing to install and nothing to connect
to — it works with the network unplugged, and everything it knows lives in that browser on that
computer.

## The idea

Most days, most people are exactly where they always are. So the app works from a **default
roster and handles the exceptions**, rather than making anybody rebuild the day from scratch:

```
days-off group  ->  leave book  ->  standing post  ->  today's move
```

1. **Days-off group** — the quarterly realignment puts everyone in a pair of days off (`M/T`,
   `T/W`, `W/R`, `R/F`, `F/S`, `S/S`, `S/M`) and they work the other five. `R` is Thursday.
2. **Leave book** — takes people out of the days they would otherwise work.
3. **Standing post** — everybody left stands in their own post automatically.
4. **Today's move** — the supervisor only touches who got pulled, who is covering, who is out.

A normal day needs no data entry at all. A move applies to **that day only**: the next day
everyone snaps back to their standing post unless they are moved again.

## Getting set up

1. **Realignment → Paste the sheet in.** Copy the grid out of the quarterly realignment
   document — heading row included — and paste it. Every name lands in its days-off column,
   `X` is read as an open spot, and the sergeant row is read as supervisors.
2. **Posts.** Edit the posts and set the minimum each one has to have.
3. **Roster.** Give each deputy their standing post. This is the step that makes the daily
   screen fill itself in, so it is worth the time.
4. **Settings → Certifications.** List what people get signed off on, then tick them per deputy
   and per post. A post that requires one only offers overtime to people who hold it.
5. **Leave book → Import a spreadsheet.** Reads `.xlsx` and `.csv` off the disk. It shows you
   the columns it found and asks which is which.

Then **Settings → Save a backup file** and put it on the share. The schedule lives in this
browser on this computer; it does not follow you to another machine and it does not survive the
browser data being cleared.

## Day to day

**Today** shows the lineup. Posts under their minimum are marked short, and each one says *why*
— "BAINBRIDGE on days off", "CALLOWAY moved to Hospital Watch", "DRAYTON on Vacation". Move somebody for
the day with the **Move** button; call somebody in off their days off with **Call in**.

**Overtime** turns each gap into a call list: the people already off that day first, then the
shift either side. Within each, whoever has been asked the fewest times, then whoever has gone
longest since being asked. The counts sit on the row, so the list defends itself — and anybody
who *cannot* be asked stays on it with the reason showing, because "why wasn't I called" has to
have an answer.

Nobody can be counted twice. A deputy already placed is locked out of the other gaps that day.

## Checking it against the paper

The **Realignment** tab works out the "Deputies On Duty" line for each weekday from the roster —
everybody on the books, less the two groups whose days off land on that day. Hold it against the
sheet. If a number is out by one, a name is in the wrong column, or a spot on the paper has
nobody in it.

## What it will not do

- It will not carry a move forward. That is what the standing assignment is for.
- It will not guess a name. An import that cannot match a name to exactly one deputy reports it
  back rather than marking the wrong person off.
- It will not quietly settle a deputy who is both in the leave book and placed on a post. It
  says so and waits for a person to decide.
- It will not rank anybody for overtime by anything other than the rotation.

## Working on it

See **[AGENTS.md](AGENTS.md)** and **[tests/README.md](tests/README.md)**.

```bash
node tests/run.js
```

The real roster is not committed to this repo — see AGENTS.md.
