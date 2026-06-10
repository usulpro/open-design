# Open Design

Local-first open-source clone of Anthropic's **Claude Design**: chat-driven design generation with a live canvas and a render→screenshot→critique visual feedback loop. MVP, no auth; projects are separated only by route (`/p/:projectId`).

**Read first:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (system design), [docs/DECISIONS.md](docs/DECISIONS.md) (ADRs for everything not public about Claude Design), [docs/research/](docs/research/) (what Claude Design actually is and how it works).

**Continuing development?** The backlog and its state live in [docs/ROADMAP.md](docs/ROADMAP.md); work it one item at a time via `.claude/skills/dev-iteration/` (one item = one verified commit).

## Layout

- `apps/web` — React 19 + Vite + Tailwind v4 SPA. Chat left, canvas right; artifacts render in `<iframe sandbox="allow-scripts" srcdoc>`. Dev server proxies `/api` → `localhost:8787`.
- Generated artifacts are **React 19 + TS apps compiled by core** (Vite + Tailwind v4 + singlefile → one self-contained HTML; source stored alongside, ADR-001 v2); exports are standalone HTML + PDF only — PPTX/Canva/presentations are out of scope (ADR-009).
- `packages/core` — Node 22 + Hono service: HTTP/SSE API, generation pipeline (generate → inner console-error loop → verifier loop with screenshots/axe/vision-critique), Playwright renderer, filesystem storage in `data/projects/<id>/`.
- `packages/shared` — **type-only** package with the API contract. In `packages/core`, import it with `import type` ONLY (types are erased at build; the package has no runtime output).

## Commands

```bash
pnpm dev          # core (8787) + web (5173) in parallel
pnpm typecheck    # all packages
pnpm test:core    # test loop 1 — core (Vitest; includes real-Chromium renderer tests)
pnpm test:web     # test loop 2a — web components (Vitest + jsdom)
pnpm test:e2e     # test loop 2b — Playwright e2e (boots core with mock provider itself)
pnpm build        # web dist + core dist
pnpm --filter @open-design/core eval   # tuning-loop eval harness (see docs/EVALS.md; --provider mock is free)
```

After ANY change, run the affected loop; before finishing a task, run `pnpm typecheck && pnpm test`. Details and the mock-provider contract: [docs/TESTING.md](docs/TESTING.md).

## Conventions

- TypeScript strict everywhere. Core uses NodeNext modules — relative imports need `.js` extensions.
- No API keys in tests: everything must work with `LLM_PROVIDER=mock`. Never write a test that calls the real Anthropic API.
- The pipeline is dependency-injected (`PipelineDeps`: provider/renderer/store) — extend by injection, not by importing singletons. Tests substitute `FakeRenderer` and `MockProvider`.
- All API request/response and SSE event shapes live in `packages/shared` — change types there first, then both sides.
- e2e owns ports 8787/5173 and refuses to reuse running servers — stop `pnpm dev` before `pnpm test:e2e`.
- `data/` and `.artifacts/` are runtime state, gitignored; never commit them.
- When changing generation prompts (`packages/core/src/prompts/`), follow the design-quality skill (`.claude/skills/design-quality/`) — the anti-slop rules there mirror Claude Design's leaked prompt and Anthropic's frontend-design skill.
- Quality/model tuning goes through the eval harness and run telemetry (`.claude/skills/tuning-loop/`, docs/EVALS.md) — one variable per cycle, pin the critic when comparing generators, verify score gains against the actual screenshots.
- Models are per-role and config-driven (ADR-010): `GENERATOR_MODEL` / `CRITIC_MODEL` (critic must be vision-capable). Never hardcode a model name outside `config.ts`.
- When changing the SPA's visible UI, verify visually per `.claude/skills/visual-review/` (Playwright MCP is configured in `.mcp.json`).

## Environment

Copy `.env.example` → `.env`. Without `ANTHROPIC_API_KEY` core auto-falls back to the mock provider — the full stack still works locally.
