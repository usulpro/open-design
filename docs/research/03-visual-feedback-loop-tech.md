# Research: Visual Feedback Loop — State of the Art (mid-2026)

> Tooling and techniques for the render → screenshot → critique → iterate loop.

## Browser-in-the-loop tooling

### Playwright MCP — the de-facto standard
- Package **`@playwright/mcp`** (Microsoft). Run: `npx @playwright/mcp@latest` (stdio MCP server).
- Key tools: `browser_navigate`, `browser_snapshot` (accessibility tree — token-cheap, default), `browser_take_screenshot` (for the vision model), `browser_resize` (responsive checks), `browser_click`/`browser_type`, console messages, network mocking, tracing.
- Best practice: **snapshots for interaction, screenshots for aesthetic judgment**.
- For a purpose-built service, calling Playwright's Node API directly (`page.screenshot({ fullPage: true })`) is cheaper and faster than MCP — MCP matters when a general agent (Claude Code) drives the loop.
- `@modelcontextprotocol/server-puppeteer` is **archived/deprecated** — don't build on it.

### Anthropic computer use
Tool type `computer_20251124` (beta header `computer-use-2025-11-24`). Overkill for a design service — a fixed render→screenshot→critique pipeline is cheaper and more deterministic.

## Design-quality techniques

### Anthropic `frontend-design` skill (the anti-slop playbook)
- "Deliberate, opinionated choices about palette, typography, and layout specific to this brief, and take one real aesthetic risk you can justify."
- **Two-pass process**: Pass 1 = token system (4–6 named colors, ≥2 typeface roles, ASCII wireframe, one "signature element"); Pass 2 = self-critique against the brief *before building*.
- Bans as defaults: warm-cream `#F4F1EA` + serif + terracotta; near-black + acid-green; broadsheet hairline-rule layout; Inter/Roboto/Arial/system fonts; purple gradients; uniform rounded corners; excessive centering.
- Quality floor: responsive to mobile, visible keyboard focus, `prefers-reduced-motion`, "remove one accessory" before finishing.
- "Critique your own work as you build, taking screenshots if your environment supports it — a picture is worth 1000 tokens."

### v0 (Vercel) approach
- Constrain output to one opinionated component system (**React + Tailwind + shadcn/ui**) — the single biggest quality lever.
- A streaming post-processor ("AutoFix") repairing errors/violations *during* generation — the second.
- Design-systems feature maps generations onto your token registry.

## Evaluation & critique

- **Vision-LLM-as-judge**: rubric-scored screenshots. Benchmarks/methods: Design2Code (checklist 0–10 per axis), DesignAsCode (Text/Image/Layout/Color), ReLook (RL with multimodal critic, generate-diagnose-refine), VisRefiner (learns from visual diffs), UI2Code^N. Judge hygiene: require reasoning before scoring; control verbosity bias.
- **Ready-made rubric**: OneRedOak/claude-code-workflows `design-review` — Claude Code subagent + Playwright MCP scoring visual hierarchy, WCAG AA+, responsive behavior, interaction patterns ("inspired by Stripe, Airbnb, Linear"). Steal this rubric structure.
- **Accessibility**: `axe-core` + `@axe-core/playwright` — run deterministically each iteration, feed violations as structured text; don't make the vision model guess contrast ratios.
- **Visual diffing**: Playwright `expect(page).toHaveScreenshot()` (pixelmatch under the hood); pixelmatch diff between iteration N and N−1 is a cheap "did the edit change what was asked" check before invoking the vision judge.

## Architecture for the generation service

**Generation**: stream code from the model (Anthropic streaming API); constrain to single-file HTML (CDN runtime) or React+Tailwind components; lint/fix pass before render.

**Sandboxed preview — two tiers**:
1. *Zero-build (Claude-artifacts style)*: `<iframe sandbox="allow-scripts" srcdoc={html}>`; inside: Tailwind Play CDN (`@tailwindcss/browser@4`), import maps → esm.sh for React, `postMessage` bridge for error reporting (capture `window.onerror`/console → feed back to the model). Alternative: Sandpack.
2. *Real-build tier*: scaffold an actual Vite project per session (web-artifacts-builder pattern) — needed for multi-file React and real shadcn/ui imports.

**The visual loop**:
1. Generate/patch code → render in headless Playwright (`chromium.launch()`, desktop viewport + 375px mobile pass).
2. Capture: screenshot (full-page), accessibility snapshot, console errors, axe-core violations, optional pixelmatch diff vs previous iteration.
3. Critique: vision model scores screenshot against a rubric (hierarchy, typography, spacing, color, slop-cluster detection) + deterministic findings as text.
4. Iterate with *targeted edits* (not regeneration) until score threshold or max N iterations; show the user the first render immediately, run the loop as progressive refinement rather than blocking.

**Prompting**: embed the frontend-design two-pass plan-then-critique process and anti-slop blacklist in the system prompt; persist a per-project design-token system and inject it into every generation.

## Sources

- https://github.com/microsoft/playwright-mcp · https://playwright.dev/docs/getting-started-mcp
- https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md
- https://github.com/anthropics/skills/blob/main/skills/web-artifacts-builder/SKILL.md
- https://github.com/OneRedOak/claude-code-workflows/tree/main/design-review
- https://v0.app/docs · https://v0.app/docs/design-systems
- https://playwright.dev/docs/accessibility-testing · https://playwright.dev/docs/test-snapshots
- https://tailwindcss.com/docs/installation/play-cdn · https://esm.sh/
- https://arxiv.org/pdf/2510.11498 (ReLook) · https://arxiv.org/pdf/2602.05998 (VisRefiner) · https://arxiv.org/pdf/2511.18538 (survey)
- https://tweag.github.io/agentic-coding-handbook/WORKFLOW_VISUAL_FEEDBACK/
- https://code.claude.com/docs/en/chrome
