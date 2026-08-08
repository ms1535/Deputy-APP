# Claude

The brief for this project is **[AGENTS.md](AGENTS.md)** — one file, shared with every other
agent working here, so the rules can't drift apart. Read it before changing anything.

The short version:

- `schedule_manager.html` is a single-file offline app for a corrections shift supervisor. No
  external requests, no build step, ever.
- The model is four layers in order: **days-off group → leave book → standing post → today's
  move**. `buildDay()` is the only place they get combined.
- A move is for one day and never carries forward. One body holds one slot per day.
- Branch from `origin/main`, never from an older copy of the file.
- `node schedule-manager/tests/run.js` must pass before you push. Fix a bug, add a spec.
- Bump the dated build marker in all three places.
- **Fetch at the start; commit, push, and merge into `main` when the work is done. Every time,
  without being asked** — see *Committing and pushing* in AGENTS.md. `main` has to be the newest
  build so nobody starts from a stale copy on a desktop. Never open a pull request unless asked.
- **Never commit the real roster.** Test fixtures use invented names.
