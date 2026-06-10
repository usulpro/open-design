---
name: test-loops
description: How to run and interpret Open Design's two test loops (core and web/e2e). Use when verifying changes, debugging failures, or adding tests.
---

# Test loops

Two hermetic loops, no API keys, deterministic. Full reference: [docs/TESTING.md](../../../docs/TESTING.md).

## Quick matrix — what to run when

| You changed | Run |
|---|---|
| `packages/core/src/**` | `pnpm test:core` |
| `packages/shared/**` | `pnpm typecheck && pnpm test` (contract change touches both sides) |
| `apps/web/src/**` | `pnpm test:web`, then `pnpm test:e2e` if user-visible |
| prompts (`core/src/prompts/`) | `pnpm test:core` + visual-review skill with real model |
| anything, before finishing | `pnpm typecheck && pnpm test` |

## Mock provider scenario contract

Drive pipeline scenarios from the prompt text (stateless, see `packages/core/src/llm/mock.ts`):
- `broken` in brief → first pass emits a console error → exercises the inner `done` loop;
- `perfect` in brief → verifier accepts on pass 1 (silent-verifier fast path);
- anything else → reject on pass 1, accept on pass 2 (one full verifier iteration).

## Failure triage

- **`browserType.launch` / executable doesn't exist** → `pnpm exec playwright install chromium` (renderer tests and e2e need it; the rest of `test:core` and all of `test:web` run without).
- **e2e: port 8787/5173 already in use** → a dev server is running; kill it (`reuseExistingServer: false` is intentional).
- **e2e failure** → trace in `apps/web/test-results/`; `pnpm exec playwright show-trace <zip>`. Screenshots of the failure state are inside the trace.
- **SSE assertions flaky** → never sleep; await the `done` event (tests collect the full stream) or Playwright's auto-waiting expectations.

## Adding tests

- Core: use `tempStore()` + `FakeRenderer` from `tests/helpers.ts`; real Chromium belongs only in `renderer.test.ts`.
- Web: mock `fetch` per-route (see `HomePage.test.tsx`); SSE streams via `ReadableStream` fixtures (see `api.test.ts`).
- e2e: keep `workers: 1`; derive assertions from roles/labels, not CSS classes.
