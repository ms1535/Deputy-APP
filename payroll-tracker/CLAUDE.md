# Claude

The brief for this project is **[AGENTS.md](AGENTS.md)** — one file, shared with every other
agent working here, so the rules can't drift apart. Read it before changing anything.

The short version:

- `payroll_tracker.html` is a single-file offline app for a corrections deputy: what the check
  will be, before it arrives. No external requests, no build step, ever. That includes a PDF
  library — the advice reader is written against the browser's own `DecompressionStream`.
- **The five real advices are the argument.** Every tax table, base and rate exists only because
  `tests/specs/04-the-check-matches-my-stubs.spec.js` passes. Never fit a rule to make a
  comparison agree; a wrong rule has to read as wrong.
- Overtime is 1.5 × the **regular** rate ($54.12), not 1.5 × base ($53.78). Ohio takes **$520** an
  exemption. The school district line carries **−$0.245**. These look like mistakes and are not.
- A day nobody has touched holds **no record at all** — it is the days-off group speaking.
  Overtime goes on top of a shift; leave comes off it.
- A one-off is not a rule. It goes against the one period it happened in.
- Money in whole cents, dates as `YYYY-MM-DD` strings, never `Date` objects.
- Branch from `origin/main`, never from an older copy of the file.
- `node payroll-tracker/tests/run.js` must pass before you push. Fix a bug, add a spec.
- Bump the dated build marker in both places.
- **Fetch at the start; commit and push when the work is done. Every time, without being asked.**
  Never push to `main`, and never open a pull request unless asked.
- **Never commit a real advice.** The test fixture is generated — `tests/fixtures/make-advice.js`.
  A real one carries a home address and a bank routing number.
