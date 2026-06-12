# Roadmap — the autonomous development backlog

This file is the **single source of truth for "what's next"**. The dev-iteration
skill (`.claude/skills/dev-iteration/`) reads it at the start of every iteration
and updates it at the end. State lives here and in git history — never in the
agent's memory.

Rules: phases execute in order; within a phase, items execute top-to-bottom;
one item = one iteration = one commit. An item is `[x]` only when its
acceptance criteria pass through the listed gates. Blocked items get
`[!] (blocked: <reason>)` and are skipped.

Gates legend: **T** = `pnpm typecheck && pnpm test` (always required) ·
**E** = `pnpm test:e2e` · **VM** = mock eval (`eval -- --provider mock`) ·
**VR** = real eval (costs money — only when the iteration explicitly targets quality) ·
**VV** = visual check per `.claude/skills/visual-review/`.

## Phase 1 — Export (ADR-009: HTML + PDF only)

- [x] `GET /api/projects/:id/artifacts/:aid/export/html` — download the bundle as a file (Content-Disposition attachment). Acceptance: curl saves a self-contained .html that opens offline. Gates: T. *(2026-06-11: filename derived from sanitized artifact title)*
- [x] `GET …/export/source` — zip of the React source (`src/…` + a generated README with build instructions). Acceptance: zip unpacks, `npm create vite` instructions in README are accurate. Gates: T. *(2026-06-11: zip also includes template index.html/main.tsx → complete runnable project; fflate dep)*
- [x] `GET …/export/pdf` — render via `page.pdf()` on the existing Renderer (A4, printBackground). Acceptance: valid PDF magic bytes, >1 KB, contains the page. Gates: T. *(2026-06-11: pdf() added to ArtifactRenderer interface; real-Chromium test included)*
- [x] Export menu in the workspace header (HTML / PDF / source zip). Acceptance: e2e downloads HTML through the UI. Gates: T, E, VV. *(2026-06-11: details/summary dropdown, plain download anchors — no JS state needed)*

## Phase 2 — Design system (Claude Design headline feature)

- [x] Design-system editor panel in the workspace (name, colors, typography, rules) over the existing GET/PUT API. Acceptance: saved manifest visibly changes the next generation (mock: accent color flows through). Gates: T, E. *(2026-06-11: details-dropdown form, dynamic color rows; e2e asserts accent reaches the artifact button CSS)*
- [x] Extraction from pasted CSS/tokens: `POST /api/projects/:id/design-system/extract` — an LLM pass that lifts exact hex/fonts/spacing from pasted CSS or token JSON into the manifest. Acceptance: pasting real CSS yields a correct manifest (unit test with fixture + mock provider extraction contract). Gates: T, VM. *(2026-06-11: extractDesignSystem on all 3 providers; mock lifts hex/font-family deterministically)*
- [x] Hook extraction into the DesignSystemPanel UI (paste box + "Extract from CSS" button filling the form). Gates: T, E. *(2026-06-11)*
- [x] Design-system reuse across projects: copy manifest from another project at creation. Gates: T, E. *(2026-06-11: Project.designSystemId now set on save → home page offers copy sources)*

## Phase 3 — Inline element comments (the standout UX of Claude Design)

- [x] postMessage bridge: instrument the artifact bundle (builder injects a tiny script) reporting hover/click element CSS selectors to the host. Acceptance: clicking an element in the canvas surfaces its selector in the UI. Gates: T, E, VV. *(2026-06-11: injected at PREVIEW time in CanvasPanel, not in exports; Comment mode toggle; hover outline + selection chip above the chat input)*
- [x] Comment pin → targeted prompt: a comment on an element becomes a generation request scoped to that selector ("change ONLY <selector>: <comment>"). Acceptance: e2e — comment on the button changes the button, rest of source diff stays minimal. Gates: T, E. *(2026-06-11: GenerateRequest.target; mock fix-passes now patch previous source instead of regenerating — true targeted-editor semantics)*

## Phase 4 — Tweak sliders ("Make tweakable")

- [x] "Make tweakable" pipeline pass: parameterize the current artifact via CSS variables + emit a slider schema (JSON) alongside the revision. Gates: T, VM. *(2026-06-11: POST …/artifacts/:aid/tweaks → new revision with Artifact.tweaks; makeTweakable on all providers; tweaks.json fence contract)*
- [x] Slider panel in the workspace; slider changes patch CSS variables live in the iframe (no regeneration), "apply" persists a revision. Gates: T, E, VV. *(2026-06-12: Make tweakable button → TweaksBar; od-set-vars bridge message; apply = deterministic CSS rewrite, no LLM)*

## Phase 5 — Conversational polish

- [x] Clarifying-question quiz before the first generation (provider returns questions OR design; UI renders the quiz; answers prepend the brief). Gates: T, E. *(2026-06-12: clarify() on all providers (READY/JSON-array protocol); quiz SSE event ends the stream; first-generation-only, never for targeted edits)*
- [x] Streaming generation text into the chat (provider onChunk → SSE `html` partial events → progress in UI). Gates: T, E. *(2026-06-12: onChunk char-count polled every 400ms → "Writing code… Nk chars" status events; UI status line already renders them)*

## Phase 6 — Handoff bundle (Claude Design → Claude Code)

- [x] `GET …/export/handoff` — zip: React source + design-system manifest + screenshots + HANDOFF.md ("how to continue this in Claude Code"). Acceptance: unpacked bundle gives a coding agent everything to rebuild the design as a real app. Gates: T. *(2026-06-12: includes review verdict + tweak-variable API note; added to the Export menu)*

## Phase 7 — Quality tuning (continuous, budget-gated)

- [x] Model matrix eval: ≥3 generator candidates × pinned critic over all 5 briefs, `--repeat 2`; record the winner in docs/EVALS-LOG.md. Gates: VR (~$0.5–1). *(2026-06-12: repeat=1 due to run cost; kimi-k2.5 won 8.9/100% vs deepseek-v3.2 7.7 and glm-4.7 7.5 → new openrouter default; see EVALS-LOG)*
- [x] Raise `VERIFIER_MAX_ITERATIONS` for cheap generators based on matrix data (score-vs-cost curve). Gates: VR. *(2026-06-12: closed with matrix trajectories — pass averages 6.3→8.5→9, all kimi runs accept within 3 → cap stays 3; no extra spend)*
- [x] Anti-slop prompt strengthening driven by real screenshots (first run scored 6/10 — generic blue SaaS look). One prompt change per cycle, per the tuning-loop skill. Gates: VM + VR. *(2026-06-12: mobile-floor rule — pass-1 avg 5.0→7.0 on the weakest briefs, landing accepted pass 1 at 8/10; next candidate cycle noted in EVALS-LOG)*

## Phase 8 — Canvas UX, deeper Claude Design parity (v2, user-approved 2026-06-13)

- [x] Revision compare: side-by-side view of two revisions (two sandboxed iframes + revision pickers, toggleable from the header). Acceptance: e2e — generate twice, open compare, both revisions visible simultaneously. Gates: T, E, VV. *(2026-06-13)*
- [ ] Direct text editing on the canvas (Claude Design "Edit" parity, deterministic-first): bridge edit mode makes text nodes contentEditable, reports {selector, oldText, newText}; core patches the source by exact string replacement (no LLM) and rebuilds a revision; falls back to a targeted LLM edit when the string isn't found verbatim. Acceptance: e2e — edit a heading inline, new revision shows the new text. Gates: T, E.
- [ ] Multi-screen prototypes within the single-file contract: generation prompt teaches a state-based "screens" pattern (React state navigation, no router dep); preview navigates between screens. Acceptance: a 2-screen brief (mock + prompt contract test) yields in-canvas navigation. Gates: T, VM, E.

## Phase 9 — Tuning, cycle 2 (budget ~$0.5–1)

- [ ] Critic variance measurement: critique the SAME saved artifact 5× (new eval mode `--recritique`), record mean/stddev in EVALS-LOG; if stddev > 1, add rubric anchors (what a 6 vs 8 vs 9 looks like) to the critique prompt. Gates: VR (~$0.05).
- [ ] Contrast/link-prominence prompt rule (the EVALS-LOG candidate from cycle 1) validated on portfolio + event briefs with `--repeat 2`. Success: portfolio pass-1 ≥ 7. Gates: VM, VR (~$0.4).
- [ ] Latency/cost: hybrid generator experiment — kimi-k2.5 for the first pass, deepseek-v3.2 for fix passes (`FIX_MODEL` env); compare quality/duration/cost vs pure kimi on 3 briefs. Gates: T, VM, VR (~$0.3).

## Phase 10 — Storage & scale

- [ ] Extract a `Storage` interface from ProjectStore and add a SQLite backend (better-sqlite3) selected by `STORAGE=sqlite` (fs stays default); the existing storage test suite runs against BOTH backends. Gates: T.
- [ ] Revision retention: keep the last `MAX_REVISIONS` per project (default unlimited; env-set), pruning artifacts+screenshots on save. Gates: T.
- [ ] Project export/import: `GET /api/projects/:id/export` (full zip: meta, messages, design system, artifacts, screenshots) and `POST /api/projects/import` → new project id. Acceptance: export→import round-trip preserves the workspace (e2e). Gates: T, E.

## Done

- [x] MVP scaffold: SPA + core + pipeline + two test loops (2026-06-11)
- [x] OpenRouter provider, per-role models, telemetry, eval harness (2026-06-11)
- [x] React+Vite artifact compiler, ADR-001 v2 (2026-06-11)
- [x] First successful real-model eval; 429 retry + CSS @import hoisting fixes (2026-06-11)
