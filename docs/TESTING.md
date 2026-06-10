# Testing — two agent-runnable loops

Both loops are hermetic (mock LLM provider — no API key, no network, no cost) and headless, with unambiguous pass/fail exit codes. They are designed to be run by coding agents after every change.

## Prerequisites (one-time)

```bash
pnpm install
pnpm exec playwright install chromium   # used by core renderer, core tests, and e2e
```

## Loop 1 — Core (`packages/core`)

```bash
pnpm test:core
```

What runs (Vitest, ~10s + one Chromium launch):

| File | Covers |
|---|---|
| `tests/storage.test.ts` | filesystem store: projects, messages, artifact revisions, screenshots, design system, path-traversal guards |
| `tests/pipeline.test.ts` | the full harness with `MockProvider` + `FakeRenderer`: reject→fix→accept verifier loop, console-error inner loop, immediate-accept path, iteration cap, error events |
| `tests/api.test.ts` | HTTP API incl. the SSE generate stream, via in-process `app.request()` |
| `tests/renderer.test.ts` | **real Chromium**: PNG screenshots (desktop+mobile), console/page error capture, axe-core findings |

Mock provider contract (drive scenarios from test prompts):
- brief containing `broken` → first generation throws a console error → exercises the inner loop;
- brief containing `perfect` → verifier accepts on pass 1;
- any other brief → verifier rejects pass 1, accepts pass 2 (one full iteration).

## Loop 2 — Web (`apps/web`)

Component/unit layer (Vitest + Testing Library, jsdom, ~5s):

```bash
pnpm test:web
```

Covers HomePage (list/empty/create+navigate), CanvasPanel (sandbox attributes), and the SSE client parser (split-frame handling, error propagation).

End-to-end layer (Playwright; boots core with `LLM_PROVIDER=mock` + Vite dev server automatically):

```bash
pnpm test:e2e
```

Covers the real product flow: create project → URL becomes `/p/:id` → prompt → pipeline streams status/critique → mock artifact visible **inside the canvas iframe** → assistant message + revision switcher → second prompt produces `rev-0002`; plus route-based project isolation.

Notes for agents:
- e2e starts its own servers on ports **8787** and **5173**; stop dev servers first (`reuseExistingServer: false` will otherwise fail fast).
- e2e data is written to `.artifacts/e2e-data/` (gitignored). Safe to delete.
- On failure, Playwright traces land in `apps/web/test-results/` — inspect with `pnpm exec playwright show-trace <trace.zip>`.

## Everything at once

```bash
pnpm typecheck && pnpm test && pnpm test:e2e
```

## Manual smoke with the real model (optional, costs tokens)

```bash
ANTHROPIC_API_KEY=sk-... pnpm --filter @open-design/core dev   # provider auto-switches to anthropic
pnpm --filter @open-design/web dev
# open http://localhost:5173, create a project, prompt something real
```
