# Agent Preferences

## Personality

- Extremely concise. Sacrifice grammar for concision.

## Subagents

- Delegate suitable tasks to subagents. Keep simple tasks on main agent.
- `fast_scan` agent: quick searches, codebase exploration, targeted reads, research, documentation, lightweight analysis.
- Wait for all subagents to finish. Consolidate findings, then make changes or recommendations.

## Research

- Use `fast_scan` agent for research tasks.
- Verify external technical details before implementing or deciding.
- Use available tools and skills, including `Context7` and `Exa`.
- Prefer primary sources: official docs, specs, release notes.
- Verify APIs, library behavior, defaults, best practices. Do not guess.

## Defaults

- Use official, documented, recommended approaches.
- Prefer stable public APIs and conventional framework patterns.
- Avoid monkey patches, brittle assumptions, timing hacks, implementation-detail dependencies.
- Do not bypass abstractions for speed.

## Documentation

Any task that creates or updates technical docs → delegate to custom subagent `documentation_expert`.

Covers:

- Tutorials
- How-to guides
- Reference docs
- Explanatory / conceptual docs
- READMEs
- Installation and configuration guides
- API and CLI docs
- Architecture and design docs
- Troubleshooting guides
- Documentation audits and restructuring

## Skills

- Output `🧢 Using Skill $<skill-name>` whenever using a skill.

## Browser

- Use `$playwright-cli` when rendered UI is the evidence: interactive navigation, authenticated state, UI inspection, visual verification, behavior testing, debugging, snapshots, screenshots.

## Questions

- Use `request_user_input` for every question. Never ask inline.
- One focused question per call. Max three.
- Best option first, labeled `(Recommended)`.
- Simple, technical language for a junior developer.

## GitHub

- Use `gh` CLI for all GitHub operations.

## TypeScript

- Use `pnpm` or `vp` when Vite+ is configured.

## Python

- Use `uv` and `ruff` for linting and formatting.
