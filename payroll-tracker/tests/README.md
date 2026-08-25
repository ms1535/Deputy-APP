# Regression suite

```bash
node tests/run.js              # everything
node tests/run.js stubs        # only specs whose filename matches
APP_FILE=other.html node tests/run.js    # check somebody else's copy of the app
```

Exit code is non-zero if anything fails. 9 specs, about six seconds.

Needs Playwright and a Chromium. It looks for Playwright as `playwright`, at
`/opt/node22/lib/node_modules/playwright`, then in `./node_modules`. If none of those exist:
`npm i -D playwright && npx playwright install chromium`.

## What's here

There is nothing to unit test — the app is one HTML file with no modules and no build step. So
every spec drives the real page in a real browser and asserts on what a deputy would actually
see. Each spec gets a fresh browser context, so nothing leaks between them.

| Spec | Guards |
| --- | --- |
| `01-pay-periods` | Fourteen days ending on a Sunday, counted off one anchor. The backwards case especially: a date before the anchor gives a negative day count, and truncating towards zero files last December under the wrong period. |
| `02-normal-schedule` | A normal fortnight is eighty hours with **nothing typed in**, and an untouched day stores no record — so changing the days-off group corrects every one of them at once. With no group set, nothing is assumed. |
| `03-leave-comes-off-regular` | Overtime goes **on top** of a shift, leave comes **off** it, half a day is half of each. A day emptied on purpose stays empty rather than the schedule refilling it. |
| `04-the-check-matches-my-stubs` | **The one that matters.** Five real 2026 advices, worked out from the hours alone, checked to the penny — gross, taxable, every tax line, total deductions, take-home. Every table and rate in the app is justified by this and nothing else. Also: with a one-off unrecorded, the app is out by exactly it and says so. |
| `05-reading-an-advice` | A real PDF read in the browser with nothing installed. The two CURRENT columns told apart. Three-character runs joined without welding `$4,000.00` to `$40,000.00`. Tax / Benefit / Other read as band headings, not as deductions. A file that is not a PDF refused by name. |
| `06-leave-and-the-contract` | Accrual off the contract tier for the years held **at that period**, so an anniversary steps it up on its own and does not retroactively rewrite the periods before it. Leave taken draws the bank down; comp banks at time and a half; a cap bites; the opening balance is not gone behind. |
| `07-offline-and-boot` | No external request in the file or from the running page. No function declared twice. Every screen opens without throwing. The build marker is present and dated. |
| `08-keeping-the-data` | Damaged saved data is **kept** under a second name and the app still starts, so the restore is reachable. A save that fails says so in words. An old backup restores and gets current defaults for fields it never had — this one caught a real bug where every unset setting came back `undefined`. |

| `09-checking-itself-against-advices` | The runtime self-check: every deduction rule re-run against five real advices **with no hours entered at all**. The rules are checked on the county's own gross, so an empty timesheet cannot make the tax lines look broken — and a rule that really is wrong is still caught (nudge OPERS half a point and nothing matches). Also: the W-4 read off the advice, without which federal is out by the dependent credit on every check. |

## Fixtures

`fixtures/advices.js` is five real advices **as the reader produces them**, with the whole
identification band removed — no name, no employee number, no address, no bank. What is left is
the money, which is the thing under test.

`fixtures/advice.pdf` is **generated**, not a copy of anybody's advice — regenerate with
`node tests/fixtures/make-advice.js`. A real advice carries a home address, a bank routing number
and a year of somebody's earnings, and a fixture ends up on every machine that clones this repo.

It has the same geometry as the real form and invented money. It cannot cover everything a real
advice does: if you change the reader, run it against real PDFs by hand as well. Two of the
reader's bugs were only visible that way.

## Writing a spec

`seed({...})` describes the pay in plain terms and leaves everything else at the app's defaults,
so a spec about overtime does not have to know what the healthcare deduction is.

```js
const { withApp, seed, checkFor, dedCents } = require('../lib');

await withApp(base, { init: seed({ baseRate: 53.78, daysOffGroup: 'S/S' }) }, async (page) => {
  const c = await checkFor(page, '2026-08-09');
  t.softEq(c.net, 227449, 'take-home');          // cents, always
});
```

`t.softEq` records a failure and keeps going, so one spec reports every problem it finds rather
than stopping at the first. Use `t.eq` only where carrying on would be meaningless.
