# Payroll & Time Tracker

A single-file, fully offline app that works out what your check will be **before** it arrives,
from the hours you actually worked — and then checks itself against the advice when it turns up.

Open `payroll_tracker.html` in a browser. There is nothing to install and nothing to connect to.
It works with the network unplugged, and everything it knows lives in that browser on that
computer.

## The idea

An advice tells you what you were paid after the fact. This works the same sum forwards:

```
days-off group  ->  the odd day you type  ->  gross  ->  every deduction  ->  take-home
```

Most days are normal, so most days need no typing. Your days-off group fills a fortnight in at
eight hours a working day and you only touch what was not normal — the overtime, the holiday,
the day you took off. Then it runs the county's own arithmetic over it.

**The arithmetic is not a guess.** Every rule in the app was worked back out of real 2026
advices and reproduces all of them to the penny. Load your advices under **Pay stubs** and the
app re-checks itself against them, line by line, and tells you if any rule has drifted.

## Getting set up

1. **Pay stubs → load several advices.** Start here. They fill in your name, employee number,
   the pay period calendar, your hourly rate, the rate your overtime is figured on, your W-4
   filing status and dependent credit, your Ohio exemptions, and your leave balances — nothing
   already set is overwritten. Load more than one: the rate that overtime is figured on can only
   be read off an advice that *has* overtime on it, and the more you load the more the app can
   check itself against.
2. **Setup → your pay and your schedule.** Set your days-off group (the same `M/T`…`S/M` groups
   the realignment sheet uses; `R` is Thursday) and check the rate.
3. **Setup → your contract.** Fill the vacation, sick and longevity tiers in **from your own
   contract**. These step up with years of service, and with your hire date set the app moves
   you up a tier on its own when you cross one. The seeded numbers match the tier the loaded
   advices show you on and say nothing reliable about the tiers either side of it.
4. **Setup → tax.** Check the W-4 figures the advice filled in. The **Tax** panel tells you how
   many of your advices the app now matches to the penny.
5. **Setup → save a backup file.** Do this now and again after. See *Where your data lives*.

## Day to day

- **This pay period** — the fortnight, day by day. A day you have not touched shows what your
  group says you worked. `+ Add` puts overtime, a holiday or leave on a day.
  - Overtime goes **on top** of the shift: 8 REG + 4 OT is a twelve-hour Tuesday.
  - Leave comes **off** it: eight hours of vacation on a work day is eight hours you were not
    there, not sixteen hours of pay.
  - *Use normal* forgets what was typed on a day and hands it back to the schedule.
- **What the check will be** — gross by code, every deduction in the band it is printed in, and
  the take-home. *How it was worked out* shows the four figures the deductions are percentages
  of; **taxable pay** is the one printed bottom-right of your advice and the first thing to check
  if a comparison goes wrong.
- **Vacation & sick** — the banks, counted forward from your opening balances using your hours
  and your contract.
- **Pay stubs** — load each advice as it arrives. *Line by line* puts the county's figure next to
  the app's for every line on the check, and marks the ones that differ.

  It answers **two separate questions**, deliberately kept apart. The *Your hours* rows compare
  the advice against your sheet — *did they pay me for what I worked?* Everything below them
  re-runs the deduction rules on the county's **own** gross — *is the app's arithmetic right?*
  Mixing the two makes both useless: run the tax rules against a fortnight nobody has typed in
  and every line reports as hundreds of dollars wrong when nothing is wrong with any of them.

## When the app and the advice disagree

One of the two is wrong, and the screen is built to help you work out which.

- **Your hours are wrong** → fix the sheet under *This pay period*.
- **A rule has moved** → open enrolment changes a benefit, a tax rate changes. Fix it under
  *Setup → what comes out of the check*, and every other advice you have loaded will confirm it.
- **Something came out once** → a uniform charge, a one-time payback, the line the advice prints
  as `(More)`. That is a **one-off**, not a rule: the stub comparison offers to record it against
  the one period it belongs to, so it does not come out of every future estimate.
- **The county is wrong** → now you have a line, an amount and a period to take to payroll.

## What is actually known, and what is seeded

Worth being straight about, because the app is only as good as this:

| | |
| --- | --- |
| **Confirmed** against five 2026 advices, exact | the federal and Ohio tables, every deduction rule, the overtime rate, the bases each deduction is figured on |
| **Read off an advice** | your rate, your leave balances, the pay period calendar |
| **Seeded — check it yourself** | the contract's vacation, sick and longevity **tiers**. Only the tier you are on now is evidenced. |

The overtime rate is worth a word. It is **not** one and a half times your hourly rate. Longevity
and anything else non-discretionary has to be folded in first, so a holiday worked pays
1.5 × $54.12 = $81.18 an hour and not 1.5 × $53.78 = $80.67. That $0.34 an hour is on your advice,
and an app that paid overtime at 1.5 × base would under-report every overtime check you ever work.

## Reading an advice with nothing installed

The PDFs are read here, in the browser. The county's advices put their text in Flate streams and
the browser already has a Flate decoder in `DecompressionStream` — the same trick the Schedule
Manager uses to open a leave book `.xlsx` on a machine that cannot install a library.

**Nothing is uploaded.** The file is read off the disk into memory and that is as far as it goes.

## Where your data lives

In this browser, on this computer, under `jak_payroll_state`. There is no server and no account.
It does not follow you to another machine and **it does not survive the browser data being
cleared**. Use **Setup → save a backup file** and keep the file somewhere you will find it.

If the saved data is ever damaged, the app keeps it under a second name rather than overwriting
it, tells you, and still starts — so the restore is reachable.

## Before you change anything

```bash
node tests/run.js
```

Read [AGENTS.md](AGENTS.md) first. It is the shared brief for anyone working on this.
