---
name: dev-iteration
description: Execute ONE iteration of Open Design's autonomous development cycle - pick the next roadmap item, implement it as a vertical slice, verify through the gates, commit, update the roadmap. Use when asked to "continue development", "do the next task", or when driven repeatedly via /loop until the stop criterion.
---

# Dev iteration — one turn of the autonomous cycle

One invocation = one roadmap item = one commit. State lives in `docs/ROADMAP.md`
and git history, never in your memory — every iteration starts by re-reading them.

## Protocol

### 1. Sync (always, even if you think you remember)
- `git log --oneline -5` and `git status` — confirm a clean tree on `main`; if dirty, finish or stash the leftover first.
- Read `docs/ROADMAP.md`. The next item = first `[ ]` in the earliest unfinished phase. Skip `[!]` blocked items.
- If the item touches prompts → also load `.claude/skills/design-quality/`; UI → `.claude/skills/visual-review/`; quality/models → `.claude/skills/tuning-loop/`.

### 2. Scope
- Implement the SMALLEST slice that satisfies the item's acceptance criteria. No drive-by refactors, no scope creep into neighboring items — if you notice adjacent work, add a new roadmap line instead of doing it.
- Shared API shapes change in `packages/shared` first, then both sides.

### 3. Implement
Follow CLAUDE.md conventions (strict TS, `.js` extensions in core, DI over singletons, mock-hermetic tests). New behavior gets tests in the same iteration — an item without tests does not pass its gates.

### 4. Verify — the gates for this item (listed per item in ROADMAP.md)
- **T** (always): `pnpm typecheck && pnpm test`
- **E** (UI/contract changes): `pnpm test:e2e` — stop dev servers first
- **VM** (pipeline/prompt changes): `pnpm --filter @open-design/core eval -- --provider mock --briefs pricing`
- **VR** (quality work only): real eval, ~$0.01–0.05/run — only when the item explicitly targets quality (Phase 7) or the user pre-approved spend
- **VV** (visible UI): visual pass per visual-review skill

### 5. Close the loop
- **Green** → tick the item `[x]` in ROADMAP.md (append a one-line note if something differs from plan) → ONE commit: `feat|fix(scope): what — why`, ending with the Co-Authored-By line from CLAUDE.md conventions. Never bundle two items in one commit.
- **Red after 2 honest fix attempts** → `git checkout .` (never leave/commit red on main), mark the item `[!] (blocked: <one-line diagnosis>)`, commit ONLY the roadmap note, move on next iteration.

### 6. Report & stop criterion
End with a 3–5 line status: what shipped, gate results, what's next, money spent (if VR ran).

**STOP (do not continue / do not reschedule) when any of:**
- every roadmap item is `[x]` or `[!]` — final report summarizing blockers;
- 3 consecutive iterations ended blocked — something systemic is wrong, escalate to the user;
- a decision genuinely belongs to the user (spend beyond pre-approved budget, scope change, destructive migration) — ask, don't guess.

## Running modes
- **Attended**: the user says "continue" / "next item" — run one iteration inline.
- **Unattended**: driven by `/loop /dev-iteration` (self-paced) — each firing runs one iteration; the stop criterion above ends the loop by NOT scheduling further work.
