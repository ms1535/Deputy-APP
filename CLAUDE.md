# Claude

The brief for this repo is **[AGENTS.md](AGENTS.md)** — one file, shared with every other agent
working here, so the rules can't drift apart. Read it before changing anything.

The short version:

- `post_monitor.html` is a single-file offline app for a corrections deputy. No external
  requests, no build step, ever.
- **Schedule Manager is not in this repo.** It has its own: `ms1535/Schedule---Manager`.
  Its old folder here was deleted on 24 September 2026 after the move; do not restore it from
  history and work on it -- that copy is out of date.
- Branch from `origin/main`, never from an older copy of the file.
- `node tests/run.js` must pass before you push. Fix a bug, add a spec.
- Bump the dated build marker in all three places.
- **Fetch at the start; commit and push when the work is done. Every time, without being
  asked** — see *Committing and pushing* in AGENTS.md. Never push to `main`, and never open a
  pull request unless asked. Finished work must not be left unpushed at the end of a turn; the
  container it lives in gets reclaimed.

Every chat works on its **own** branch — the one it was given when it started — and never pushes
to another chat's. One app per chat, and nothing kept local. See *One chat, one app, one branch*
in AGENTS.md.
