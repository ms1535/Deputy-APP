# Working on this repo

Read this before changing anything. It is the shared brief for every agent and person working
here — Claude, Codex, whoever comes next.

## What this is

`post_monitor.html` is a single-file, fully offline web app used by a corrections deputy on
**E5 housing unit, JAK facility**, Franklin County Sheriff's Office. One deputy watches a
housing unit alone; the app times their security rounds, tracks who is off the unit, fills the
county's paper forms, and produces the sheets they print at the end of shift.

Two things follow from that, and they are not negotiable:

- **It runs with the network unplugged.** One jail computer, locked-down browser, no CDN, no
  npm, no build step. Every library and font is inlined — that is why the file is 3.8MB. Never
  add an external `<script>`, `<link>`, webfont URL, or `fetch`. A vendor folder is not an
  option; the file gets copied around on its own.
- **A bug here costs somebody's shift, or their record of it.** The shift log gets hand-copied
  into a paper log book. The overdue alarm is the only thing telling a lone deputy a round is
  late. When in doubt, fail loudly and keep the deputy's data.

`post_monitor_guide.html` is the printed quick-reference that lives by the post computer. If a
change alters what the deputy sees or presses, update the guide in the same commit.

## Branches

| Branch | Whose |
| --- | --- |
| `main` | Integration only. Merge into it; don't develop on it. |
| `claude/app-appearance-vwgy0x` | Claude |
| `codex/post-monitor` | Codex |

**Always start from `origin/main`.**

```bash
git fetch origin main
git checkout -B <your-branch> origin/main
```

This is not boilerplate. Twice now a change has arrived built on an older copy of the file, and
because it was a whole-file replacement it silently reverted work that had shipped in between —
including two data-loss fixes.

### If work arrives as a file rather than a branch

Someone working in a separate repo will hand you a whole `post_monitor.html`. A 3.8MB diff is
not something anyone reads, so don't pretend to. Run this first:

```bash
node tests/intake.js path/to/their_post_monitor.html
```

It reports the build number on each side, and **what the incoming file would remove** — every
function, element id and storage key that exists here and not there. Each of those is either a
deliberate removal or a silent revert, and they have to be told apart one at a time. It exits
non-zero if there's anything to look at.

Then run the suite against the file itself:

```bash
cp path/to/their_post_monitor.html ./candidate.html
APP_FILE=candidate.html node tests/run.js
```

Take the parts that are good. Don't take the file.

## Before you push

```bash
node tests/run.js
```

All specs must pass. The suite drives the real page in a real browser and asserts on what a
deputy would see. It exists because the failures it covers have already happened at least once.

- Fixed a bug? **Add a spec for it in the same commit.** That is how it stays fixed.
- A spec fails and you believe the new behaviour is right? Change the spec in the same commit
  and say why in the message. Never delete a spec to make a run go green.
- Checking someone else's copy of the file: `APP_FILE=their.html node tests/run.js`.

See `tests/README.md` for how the suite is laid out.

## Committing and pushing — do it without being asked

**This is standing authorisation. Michael does not want to ask for it every time, and should
not have to.**

At the start of a session, before you touch anything:

```bash
git fetch origin main
git checkout -B <your-branch> origin/main
```

When a piece of work is finished — tests green, build marker bumped — commit it and push it to
your own branch. Do not wait to be told. Do not leave finished work sitting in the working tree
at the end of a turn: this repo is checked out in a container that gets reclaimed, and anything
unpushed is simply gone.

- Commit in real pieces, one concern each, with a message that says **why**, not just what.
- Push to your own branch (`git push -u origin <your-branch>`). Never to `main`.
- **Do not open a pull request unless you are asked to.** Pushing is reversible; a PR pings
  people.
- If the tests are red, do not commit your way around it. Fix it, or say plainly that it is
  broken and what you tried.

The one thing to stop and ask about is anything that destroys work that is not yours: a force
push, a hard reset over commits somebody else made, deleting a branch.

## One chat, one app, one branch

Several chats work on this repo, and none of them can read another's conversation. What one
leaves in git is all the next one knows. So:

- **One app per chat.** Post monitor work in a post monitor chat; Schedule Manager work in a
  Schedule Manager chat. They are separate files with separate specs. A chat doing both is how a
  Schedule Manager build came to be made in a post monitor chat, kept on one desktop, and found a
  day later only because it was sent somewhere else for review.
- **Each chat on its own branch** — the one it was given when it started. Never push to another
  chat's branch, not even to help. Two chats pushing to one branch is how one overwrites the
  other. This repo's CLAUDE.md used to name a single "Claude's branch" for everybody, and three
  chats ended up sharing it.
- **Nothing kept local.** Whatever is built gets pushed to that chat's branch — including a build
  that is not going to `main`, and one that is going straight to supervisors as a file. A build
  that lives on one computer is invisible to every other chat and one wiped laptop from gone.
- **Say why in the commit message.** It is the only record of your reasoning the next chat gets.

## Build numbers

The marker is `Build 2026-07-26.N`, and it appears in **three** places that must agree:

- `post_monitor.html` — page footer
- `post_monitor.html` — top of the Post Settings panel
- `post_monitor_guide.html` — the subtitle under the title

Bump `N` by one for every change that reaches `main`. Keep the dated form: `Build 116` on its
own cannot tell anyone which copy is sitting on the share, and that is the first question when
somebody rings up about the app.

If both branches bump to the same number, whoever merges second takes the next one up.

## Sharing one enormous file

Everything is in `post_monitor.html`, so two agents editing it at once will conflict. Reduce the
damage:

- Small, focused commits. One concern each.
- Merge `origin/main` into your branch often rather than saving it all for the end.
- Say in the commit message which region you touched — the file has section banner comments
  (`// ===== 5. CELL AVAILABILITY TRACKER =====`) and naming them helps the next merge.
- Resolving a conflict here means reading both sides. Never take one side wholesale to make the
  conflict go away; that is the same failure as starting from an old copy.

## House style

- Comments explain **why**, especially when the obvious approach was wrong. Several comments in
  the file record a bug that was fixed the wrong way first — leave those in.
- Write for the deputy. Button labels and messages say what will happen in plain words, not
  "Export" and "Sync". Michael's brief: *"I just want it to work, easy and simple, my coworkers
  aren't the brightest with tech."*
- Don't call something a download when it saves to the share, and don't say a file was saved
  without saying where.
- Match the surrounding code. No frameworks, no build tooling, no reformatting of untouched
  regions — a whitespace-only reflow of a 3.8MB file makes the next merge unresolvable.

## What the app talks to

- **The share:** `G:\SHRFCORR\JAK E5\Deputy APP`, reached through the File System Access API.
  The deputy links that folder once. Its subfolders: `Post Monitor Forms for the app` (blank
  PDFs, never written to), `Completed Forms` (filled county forms), `Post Monitor Backup-Handoff
  Folder` (the app's own files). The three unit sheets — floorboard, rec, movement — save in the
  linked folder itself.
- **localStorage**, under the `jail_` and `jak_` prefixes, plus one IndexedDB store holding the
  folder handle. There is no server and no account.
