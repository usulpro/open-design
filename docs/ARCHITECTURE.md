# Open Design — Architecture

Open Design is a local-first, open-source clone of Anthropic's **Claude Design** (Anthropic Labs, April 2026): a chat-driven design generator with a live canvas, an agentic generation harness, and a visual feedback loop. MVP goal: reproduce Claude Design's behavior and capabilities as faithfully as possible — or better — in a form that runs locally and deploys to a VPS as a simple SPA + Node service. No auth, no accounts; projects are separated only by router paths.

The design is grounded in three research reports (see [docs/research/](research/)):
- [01 — official docs & Anthropic skills](research/01-official-docs.md)
- [02 — community knowledge & leaked system prompt](research/02-community-and-internals.md)
- [03 — visual feedback loop tech](research/03-visual-feedback-loop-tech.md)

## 1. What we are cloning

Claude Design, distilled:

| Claude Design | Mechanism (per research) | Open Design MVP |
|---|---|---|
| Chat left, live canvas right | Two-panel SPA; artifacts are live HTML, not images | ✅ same |
| Agentic generation harness | Claude Code-style tool loop writing HTML/CSS/JS | ✅ pipeline in `@open-design/core` |
| Cheap inner QA loop | `done` tool: render artifact, return console errors, fix, repeat | ✅ headless Chromium render + console capture |
| Expensive outer QA loop | `fork_verifier_agent`: background subagent screenshots + vision analysis, silent on pass | ✅ verifier pass: screenshot → axe-core → vision critique → iterate (5–15 iterations per Anthropic's harness blog; MVP defaults to 3) |
| Design system per team | Reads codebase/design files → persistent token manifest injected into every prompt (cf. Stitch's `design.md`) | ✅ per-project `design-system.json`, editable; extraction from references post-MVP |
| Iteration: chat / inline comments / direct edits / tweak sliders | Comments = element-targeted prompts; edits = background regeneration; sliders = artifact parameterized via CSS variables | MVP: chat iteration. Post-MVP: element comments, sliders |
| Export: standalone HTML, ZIP, PDF, PPTX, Canva; handoff bundle to Claude Code | Artifacts are already standalone HTML | MVP: standalone HTML. Post-MVP: PDF via Chromium print. **PPTX/Canva/presentations excluded by decision (ADR-009)** |
| Anti-slop design quality | `frontend-design` skill rules embedded in system prompt | ✅ same rules in `packages/core/src/prompts/` |

## 2. System overview

```
┌────────────────────────────┐         ┌──────────────────────────────────────┐
│   apps/web  (SPA)          │  HTTP   │   packages/core  (Node service)      │
│  React + Vite + Tailwind   │ ──────▶ │   Hono HTTP API + SSE                │
│                            │   SSE   │                                      │
│  /            project list │ ◀────── │  ┌─────────── pipeline ───────────┐  │
│  /p/:projectId workspace   │         │  │ 1 context    (design system,   │  │
│   ├─ ChatPanel             │         │  │              history, source)  │  │
│   └─ CanvasPanel           │         │  │ 2 generate   React+TS source   │  │
│      <iframe sandbox       │         │  │ 3 compile    vite build →      │  │
│       srcdoc={html}>       │         │  │              1 HTML (fix loop) │  │
└────────────────────────────┘         │  │ 4 inner loop (render → console │  │
                                       │  │              errors → fix)     │  │
                                       │  │ 5 verifier   (screenshot →     │  │
                                       │  │   axe-core → vision critique → │  │
                                       │  │   iterate until accept/max N)  │  │
                                       │  └────────────────────────────────┘  │
                                       │   Providers: anthropic|openrouter|mock│
                                       │   Builder: Vite+React+Tailwind→1 file│
                                       │   Renderer: Playwright Chromium      │
                                       │   Storage: filesystem data/projects/ │
                                       └──────────────────────────────────────┘
```

Two packages plus shared types:

- **`apps/web`** (`@open-design/web`) — the SPA. No business logic; talks to core over `/api`.
- **`packages/core`** (`@open-design/core`) — the generation harness, HTTP API, storage, renderer. In production it also serves the built SPA, so a VPS deployment is a single Node process.
- **`packages/shared`** (`@open-design/shared`) — TypeScript types for the API contract (`Project`, `Artifact`, `Critique`, `GenerateEvent`, …).

## 3. Frontend (`apps/web`)

- **Stack**: React 19, Vite, TypeScript, Tailwind CSS v4, `react-router`.
- **Routes** (router-based project separation, no auth):
  - `/` — project list, create/delete project.
  - `/p/:projectId` — workspace: ChatPanel (left) + CanvasPanel (right).
- **CanvasPanel** renders the current artifact in `<iframe sandbox="allow-scripts" srcdoc={html}>`. Artifacts are **React 19 + TS apps compiled by core into one self-contained HTML file** (ADR-001 v2: Vite + Tailwind v4 + singlefile) — the preview stays a trivial srcdoc, no servers per artifact.
- **Generation UX**: POST `/api/projects/:id/generate` is consumed as an SSE stream. The UI shows pipeline status ("generating…", "rendering…", "critiquing… score 6/10, 3 issues"), live-updates the canvas as soon as HTML is available (progressive refinement, like Claude Design's collapsible tool steps), and appends the final assistant message.
- **Revisions**: every generation produces a new artifact revision; the workspace has a revision switcher (Claude Design keeps v2/v3 file copies).
- Dev server proxies `/api` → core (`localhost:8787`).

## 4. Core (`packages/core`)

### HTTP API (Hono)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness + provider info |
| GET/POST | `/api/projects` | list / create |
| GET/DELETE | `/api/projects/:id` | read / delete |
| GET | `/api/projects/:id/messages` | chat history |
| GET | `/api/projects/:id/artifacts` | revision list |
| GET | `/api/projects/:id/artifacts/:artifactId` | one revision (incl. HTML) |
| GET | `/api/projects/:id/artifacts/:artifactId/screenshot` | verifier screenshot (PNG) |
| GET/PUT | `/api/projects/:id/design-system` | token manifest |
| POST | `/api/projects/:id/generate` | run pipeline, stream `GenerateEvent` SSE |

In production (`NODE_ENV=production`) core also serves `apps/web/dist` with an SPA fallback.

### Generation pipeline (the Claude Design harness, reproduced)

1. **Context assembly** — system prompt (`prompts/system.md`: role, output contract, anti-slop rules from Anthropic's `frontend-design` skill) + the project's `design-system.json` rendered as a DESIGN.md-style manifest + chat history + current artifact HTML when iterating.
2. **Generate** — the LLM writes a small **React 19 + TypeScript app** as path-annotated fenced files (`src/App.tsx`, components, optional `src/index.css`). Constraining output to a single opinionated stack is the v0-proven quality lever; targeted edits of the previous source, not regeneration, when iterating.
3. **Compile (ADR-001 v2)** — `ViteArtifactBuilder` builds the source with Vite + Tailwind v4 + singlefile into **one self-contained HTML document**. Build errors loop back to the generator verbatim (build-fix loop, max `INNER_LOOP_MAX` rounds) — TS/JSX mistakes are caught before any rendering.
4. **Inner loop (clone of `done`)** — render the HTML in headless Chromium (Playwright Node API — cheaper and more deterministic than MCP for a fixed pipeline), collect `console.error` + `pageerror`. If errors: feed them back to the generator, rebuild, re-render. Max `INNER_LOOP_MAX` rounds (default 2).
5. **Verifier (clone of `fork_verifier_agent`)** — screenshot at desktop (1440×900) and mobile (375×812) viewports, run axe-core (deterministic findings the vision model shouldn't guess at), then ask the vision model to critique the screenshot against a rubric (visual hierarchy, typography, spacing, color, slop-cluster detection; JSON verdict `{score, accept, issues[]}`). If not accepted and `VERIFIER_MAX_ITERATIONS` (default 3) not reached: feed issues to the generator and repeat from step 3. *Silent on pass* — an accepted design ends the loop immediately.
6. **Persist & stream** — artifact revision (bundle + React source) + iteration records (screenshots, critiques, durations) written to disk; every step emitted as an SSE `GenerateEvent` so the UI can show live progress.

### LLM provider abstraction

```
LlmProvider
 ├─ generateHtml(context, onChunk): streamed HTML generation / targeted edit
 └─ critique(screenshots, axeFindings, brief): Critique JSON
```

Models are configured **per role** (ADR-010): `GENERATOR_MODEL` writes code, `CRITIC_MODEL` judges screenshots (must be vision-capable). Three providers:

- **`anthropic`** — `@anthropic-ai/sdk`; both roles default to the latest Opus (Claude Design runs on Anthropic's most capable vision model). The quality reference.
- **`openrouter`** — OpenAI-compatible protocol over plain fetch; one implementation covers OpenRouter's whole catalog (DeepSeek, Qwen, Kimi, GLM, Gemini, …) and any compatible endpoint via `OPENROUTER_BASE_URL` (direct vendor APIs, local vLLM/Ollama). The experimentation workhorse — switch models via env, no code changes.
- **`mock`** — deterministic, key-free templates with valid/invalid variants. Powers the entire test loop and key-less local dev (`LLM_PROVIDER=mock`).

### Telemetry & evals (ADR-011)

Every pipeline run appends a `RunRecord` to `<dataDir>/runs.jsonl`: models used, score per verifier pass, accepted flag, inner-loop rounds, generation/critique calls, token usage, axe violations, duration, error. The eval harness (`pnpm --filter @open-design/core eval`) runs a fixed brief set across model configs through the real pipeline and emits comparison reports to `.artifacts/evals/<ts>/`. Together they form the AI-driven tuning loop documented in [docs/EVALS.md](EVALS.md).

### Storage (filesystem, no DB)

```
data/projects/<projectId>/
  project.json            # Project
  messages.json           # ChatMessage[]
  design-system.json      # DesignSystem (optional)
  artifacts/rev-0001.html # self-contained artifact revisions
  screenshots/rev-0001-desktop.png, rev-0001-mobile.png
```

Anonymous MVP: a project id in the URL is the only access control, matching "no auth, router-based separation". A DB can replace this later behind the same storage interface.

## 5. Testing — two agent-runnable loops

Both loops are designed to be run headlessly by coding agents with unambiguous pass/fail output. See [docs/TESTING.md](TESTING.md).

1. **Core loop** — `pnpm test:core` (Vitest): storage unit tests; pipeline integration tests with the mock provider (no API key, no network); renderer tests against real headless Chromium (screenshot produced, console errors captured).
2. **Web loop** — `pnpm test:web` (Vitest + Testing Library, jsdom) for components, and `pnpm test:e2e` (Playwright) for the full stack: Playwright boots core with `LLM_PROVIDER=mock` + the Vite dev server, then drives the real UI — create project → send prompt → artifact appears in the canvas iframe.

## 6. Deployment (VPS)

Single Node process: `pnpm build` produces `apps/web/dist` (static SPA) and compiled core; `NODE_ENV=production node packages/core/dist/index.js` serves both API and SPA on one port. Put nginx/Caddy in front for TLS if desired. systemd unit example in the README. Requires Chromium for Playwright (`pnpm exec playwright install --with-deps chromium`).

## 7. Decisions for non-public internals

Recorded in [docs/DECISIONS.md](DECISIONS.md): single-file HTML artifact format, silent-verifier loop shape and iteration caps, mock provider as a first-class citizen, srcdoc sandbox preview, filesystem storage, serving SPA from core.

## 8. Post-MVP roadmap (Claude Design parity)

1. **Element-level inline comments** — postMessage bridge from the canvas iframe reporting the clicked element's CSS selector; comment becomes an element-targeted prompt.
2. **Tweak sliders** — a "make tweakable" pass that parameterizes the artifact via CSS variables and emits a slider schema.
3. **Design-system extraction** — upload CSS/screenshots/repo URL → extraction prompt builds `design-system.json` (the headline Claude Design feature).
4. **Export** — PDF via headless Chromium print (`page.pdf()` on the existing renderer); **handoff bundle** (artifact + design system + build notes) for Claude Code. PPTX/Canva/presentation formats are out of scope (ADR-009).
5. **Clarifying-question "quiz"** before first generation; **direct canvas edits** with background regeneration.
