---
name: visual-review
description: How to visually verify UI changes in Open Design (the SPA shell or generated-artifact templates) using the Playwright MCP server. Use after any change that affects what users see.
---

# Visual review loop

A picture is worth 1000 tokens — never sign off on UI work from code alone. The `playwright` MCP server is configured in `.mcp.json` (headless Chromium).

## Reviewing the SPA shell (apps/web)

1. Start the stack: `pnpm dev` (core on 8787, web on 5173). Verify with `curl -s localhost:8787/api/health`.
2. `browser_navigate` → `http://localhost:5173`, then drive the real flow: create a project, send a prompt (mock provider responds in seconds without a key).
3. Use `browser_snapshot` (accessibility tree) for interaction and assertions; use `browser_take_screenshot` when judging visual quality — that is what screenshots are for.
4. Check both viewports: `browser_resize` to 1440×900 and 375×812.
5. Read `browser_console_messages` — a clean pass has zero errors.

## Reviewing generated-artifact quality (core prompts/templates)

1. Produce an artifact: `curl -s -X POST localhost:8787/api/projects -d '{"name":"review"}'`, then POST `{"prompt":"..."}` to `/api/projects/<id>/generate` and wait for the `done` event.
2. The pipeline already saved verifier screenshots — fetch `/api/projects/<id>/artifacts/rev-0001/screenshot` (`?viewport=mobile` for the mobile pass) and view the image.
3. Judge against the rubric in `.claude/skills/design-quality/SKILL.md` (hierarchy, typography, spacing, color, craft, brief fit + the banned-defaults list).
4. For real-model prompt changes, repeat with `ANTHROPIC_API_KEY` set — mock output only proves plumbing, not taste.

## What "pass" means

- No console errors; layout holds at both viewports; focus states visible.
- Screenshot would survive the design-quality rubric at score ≥ 8.
- If you changed e2e-visible behavior, `pnpm test:e2e` is green (stop `pnpm dev` first — e2e refuses shared servers).
