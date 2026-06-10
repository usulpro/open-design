# Open Design — Decision Records

Claude Design is closed-source. Where its internals are not public, we made explicit decisions, informed by the research in [docs/research/](research/). Format: context → decision → consequences.

## ADR-001 (v2): Artifact = React + Vite source, compiled by core into one self-contained HTML file

**Context.** Claude Design renders live HTML on its canvas and exports "standalone HTML". v0's experience shows constraining output format is the biggest quality lever. Product decision (2026-06-11, revised same day): artifacts must be **real React** — components, props, hooks, TypeScript — paired with a lightweight static-build framework. v1 of this ADR chose Preact+HTM for zero-build; superseded because the user wants genuine React.

**Decision.** The model writes a small **React 19 + TypeScript** application as path-annotated fenced files (` ```tsx src/App.tsx `, components under `src/`, optional `src/index.css`). Core compiles it with the **Vite JS API + @vitejs/plugin-react + Tailwind CSS v4 + `vite-plugin-singlefile`** (`ViteArtifactBuilder`), producing **one self-contained HTML document** — so everything downstream (srcdoc preview, screenshot renderer, HTML/PDF export) keeps the single-file contract. Build dirs are unique temp folders under `packages/core/.artifact-builds/` (bare imports resolve against core's node_modules; parallel-safe; auto-cleaned). The template owns `index.html`/`src/main.tsx`; `@import "tailwindcss"` is enforced in `index.css`. No external JS deps beyond react/react-dom; no network calls in artifacts.

Build failures feed a **build-fix loop** (same shape as the console-error loop, capped by `INNER_LOOP_MAX`) — TS/JSX errors are caught before rendering and returned to the generator verbatim.

Rejected alternatives: Preact+HTM (not real React — user requirement); React + babel-standalone (~2 MB runtime transpiler); Astro islands (two languages for the LLM, hydration complexity); Next/React-Router framework builds (5–15 s per iteration, breaks single-file export — reconsider if multi-page prototypes become a goal).

**Consequences.** Real hooks/state/props and full Tailwind (not the CDN subset); +0.5–2 s build per iteration; artifact revisions store both the bundle (`html`) and the **React source** (`source`) — exporting the source as a project is nearly free and strengthens the future Claude Code handoff bundle. The mock provider emits real compiling React/TSX, so the whole loop works offline.

## ADR-009: Export scope = standalone HTML + PDF only

**Context.** Claude Design exports to Canva, PDF, PPTX, ZIP and standalone HTML. Product decision (2026-06-11): PPTX, Canva and everything presentation/PowerPoint-related is excluded from this project.

**Decision.** Supported export formats are exactly two: **standalone HTML** (free — artifacts already are that, MVP) and **PDF** via headless Chromium print (`page.pdf()` on the existing Playwright renderer, post-MVP). No PPTX, no Canva, no deck/slide use cases in prompts, skills, or UI.

**Consequences.** No document-format dependencies; the renderer is the single export engine. "Pitch decks / presentations" disappears from the product's use-case list — Open Design targets prototypes, wireframes, explorations, one-pagers and marketing pages.

## ADR-010: Model flexibility — per-role models, OpenRouter as universal gateway

**Context.** Claude Design runs on one fixed Anthropic model. Product decision (2026-06-11): Open Design must allow experimenting with arbitrary models (including cheap/Chinese ones) and comparing results, switching without code changes.

**Decision.** Three principles:
1. **Two model roles**: `GENERATOR_MODEL` (text→code; vision not required) and `CRITIC_MODEL` (judges screenshots; MUST be vision-capable) are configured independently — the cost/quality sweet spot is usually a cheap generator + a strong vision critic, since the verifier loop compensates generator weakness with iterations.
2. **`openrouter` provider** speaks the OpenAI-compatible protocol via plain fetch, covering OpenRouter's whole catalog (DeepSeek, Qwen, Kimi, GLM, Gemini, …) and, via `OPENROUTER_BASE_URL`, any other compatible endpoint (direct vendor APIs, local vLLM/Ollama). Critique uses prompt-shaped JSON, not forced tool calling — tool support is uneven across catalog models.
3. **All selection lives in config** (`LLM_PROVIDER` + the two model envs); the eval harness builds configs programmatically to benchmark model matrices (docs/EVALS.md).

**Consequences.** Model experiments are an env change or one `--configs` flag; telemetry records generator/critic per run so results stay attributable. Anthropic remains the quality reference (`LLM_PROVIDER=anthropic`).

## ADR-011: Telemetry-first tuning loop

**Context.** The core must be tunable by AI agents (prompts, model choice, deterministic pipeline code) with maximum metric/log coverage — "analysis and tuning" as a repeatable cycle, not vibes.

**Decision.** Two instruments, both file-based and agent-readable:
1. **Run telemetry**: every pipeline run appends a `RunRecord` line to `<dataDir>/runs.jsonl` — models used, scores per verifier pass, accepted flag, inner-loop fix rounds, generation/critique call counts, token usage, axe violations, HTML size, duration, error. The iteration screenshots referenced by each artifact stay on disk next to it.
2. **Eval harness** (`pnpm --filter @open-design/core eval`): fixed brief set × model configs through the real pipeline, emitting per-cell and per-config reports (markdown + JSON) into `.artifacts/evals/<ts>/`.

The tuning cycle is: run evals → read report + runs.jsonl + screenshots → change ONE thing (prompt, model, deterministic code) → re-run → compare. Documented for agents in docs/EVALS.md and `.claude/skills/tuning-loop/`.

**Consequences.** Mock-provider evals validate the harness itself for free; real evals cost tokens and are explicitly opt-in. The critic's score is the primary metric and is itself model-dependent — cross-model comparisons should pin the SAME critic while varying generators.

## ADR-002: Two-tier QA loop — cheap console pass + silent verifier

**Context.** The leaked system prompt reveals Claude Design's loop: `done` returns console errors (cheap, synchronous), then `fork_verifier_agent` spawns a background subagent that screenshots and probes layout, "silent on pass". Anthropic's harness blog describes 5–15 generator–evaluator iterations using Playwright.

**Decision.** Reproduce both tiers in-process: (1) inner loop — render in headless Chromium, return console/page errors to the generator, max 2 fix rounds; (2) verifier — desktop+mobile screenshots, axe-core, vision critique with a JSON verdict `{score, accept, issues[]}`; iterate on rejection, stop immediately on accept. Default `VERIFIER_MAX_ITERATIONS=3` (configurable up to the 5–15 range) to keep MVP latency/cost sane.

**Consequences.** Faithful behavior at MVP scale; the verifier is a function, not a subagent — can be promoted to a parallel background agent later without changing the API contract.

## ADR-003: Mock LLM provider is a first-class citizen

**Context.** Not in Claude Design (it has one model). But our test loops must be runnable by coding agents without API keys, deterministically.

**Decision.** `LlmProvider` interface with `anthropic` and `mock` implementations selected by `LLM_PROVIDER` env. The mock streams deterministic HTML templates (including a broken-on-purpose variant to exercise the inner loop) and scripted critiques (reject-then-accept to exercise the verifier).

**Consequences.** `pnpm test` and `pnpm test:e2e` are hermetic (no network, no key, no cost). Real-model behavior is validated manually / in a separate smoke script.

## ADR-004: Playwright Node API in the pipeline; Playwright MCP for dev agents

**Context.** Playwright MCP is the standard way to give an *agent* eyes, but it is token-heavy; for a fixed pipeline the Node API is cheaper and deterministic. Puppeteer MCP is archived.

**Decision.** The core pipeline calls Playwright's Node API directly (`chromium.launch()` → `page.screenshot()`). `@playwright/mcp` is configured in `.mcp.json` for *development-time* visual review by coding agents working on Open Design itself.

**Consequences.** No MCP dependency at runtime; one Chromium install serves pipeline, e2e tests, and the MCP server.

## ADR-005: Sandboxed `srcdoc` iframe preview

**Context.** Claude Design's canvas renders live artifacts in the browser; community clones (nexu-io/open-design, Lovable) use sandboxed iframes.

**Decision.** `<iframe sandbox="allow-scripts" srcdoc={html}>` — no `allow-same-origin`, so artifact JS cannot touch the host app. A postMessage bridge (post-MVP) will carry runtime errors and element-comment selections host-ward.

**Consequences.** Strong isolation with zero infrastructure. Artifacts cannot use localStorage/cookies — acceptable for design previews.

## ADR-006: Filesystem storage, no DB, no auth

**Context.** MVP requirement: local + simple VPS deployment, no accounts, router-based project separation.

**Decision.** Everything under `data/projects/<id>/` as JSON + HTML + PNG. Project id (nanoid) in the URL is the only access control. A `Storage` module isolates this so SQLite/Postgres can replace it later.

**Consequences.** Zero setup; `data/` is trivially backed up; not safe for hostile multi-tenant use — explicitly out of MVP scope.

## ADR-007: Core serves the SPA in production

**Context.** "Simple SPA on a VPS" — one process is simpler than SPA-on-nginx + API service.

**Decision.** `NODE_ENV=production` makes core serve `apps/web/dist` with SPA fallback on the same port as `/api`.

**Consequences.** Deployment = build + one systemd unit. Dev still uses Vite's dev server with `/api` proxy.

## ADR-008: Design system as editable JSON manifest

**Context.** Claude Design builds a per-team design system from codebases/design files and injects it into every generation; Google Stitch uses a `design.md` manifest — the most copyable pattern.

**Decision.** Per-project `design-system.json` (colors, typography, rules free-text) rendered into the prompt as a DESIGN.md-style block. MVP: edited via API/UI form. Extraction from pasted CSS / screenshots / repo is post-MVP feature #3.

**Consequences.** Parity with the prompt-injection mechanism now; extraction can be added as a pure prompt feature later.
