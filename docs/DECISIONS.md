# Open Design — Decision Records

Claude Design is closed-source. Where its internals are not public, we made explicit decisions, informed by the research in [docs/research/](research/). Format: context → decision → consequences.

## ADR-001: Artifact format = one self-contained HTML file

**Context.** Claude Design renders live HTML on its canvas and exports "standalone HTML". The leaked prompt shows the agent writing plain HTML/CSS/JS files. v0's experience shows constraining output format is the biggest quality lever.

**Decision.** Every artifact revision is exactly one self-contained HTML document. Allowed runtime: inline CSS/JS, Tailwind Play CDN (`@tailwindcss/browser@4`), esm.sh import maps (React 19 etc.), Google Fonts. No build step, no multi-file artifacts in MVP.

**Consequences.** Preview is a trivial `srcdoc` iframe; export-as-HTML is free; rendering for screenshots needs no bundler. Multi-file React projects (web-artifacts-builder "real-build tier") deferred to post-MVP.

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
