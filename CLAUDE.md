# Claude

The brief for this repo is **[AGENTS.md](AGENTS.md)** — one file, shared with every other agent
working here, so the rules can't drift apart. Read it before changing anything.

The short version:

- `post_monitor.html` is a single-file offline app for a corrections deputy. No external
  requests, no build step, ever.
- Branch from `origin/main`, never from an older copy of the file.
- `node tests/run.js` must pass before you push. Fix a bug, add a spec.
- Bump the dated build marker in all three places.

Claude's branch is `claude/app-appearance-vwgy0x`.
