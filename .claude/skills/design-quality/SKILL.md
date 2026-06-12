---
name: design-quality
description: Rules for writing or modifying design-generation prompts, mock templates, and critique rubrics in Open Design. Use whenever touching packages/core/src/prompts/ or any code that produces or evaluates design HTML.
---

# Design quality (anti-slop) rules

Open Design's whole value is that generated designs do NOT look like default AI output. These rules mirror Claude Design's leaked system prompt and Anthropic's official `frontend-design` skill — keep them intact when editing prompts, and apply them yourself when authoring any HTML/CSS that ships as a template or example.

## The contract every generated artifact must satisfy

- A small **React 19 + TypeScript app** (ADR-001 v2): path-annotated fenced files (` ```tsx src/App.tsx `), required default-exported `App`, components with typed props, `useState`/`useEffect` for interactive regions; core compiles it (Vite + Tailwind v4 + singlefile) into one self-contained HTML. Tailwind utilities + `src/index.css` for the rest; Google Fonts via CSS `@import`; no JS deps beyond react/react-dom, no fetch/CDN scripts — data as typed constants. Never write `src/main.tsx`/`index.html` (template owns them).
- Responsive at 1440px and 375px; visible `:focus-visible` states; respects `prefers-reduced-motion`.
- Mobile floor (data-driven, see docs/EVALS-LOG.md — the #1 reviewer rejection): hero value proposition above the fold at 375×812; body ≥16px, secondary ≥14px with AA contrast; touch targets ≥44px.
- Real copy, active voice, precise action labels ("Save changes", never "Submit"). No lorem ipsum, no emoji decoration.
- No slides, decks, PPTX or presentation formats — out of scope by decision (ADR-009). Exports are standalone HTML and PDF only.

## Banned defaults ("AI slop")

- Excessive centered layouts, purple gradients, uniform rounded corners.
- Overused fonts as defaults: Inter, Roboto, Arial, bare system stacks.
- The three known AI-default looks: warm-cream `#F4F1EA` + serif + terracotta; near-black + acid-green accent; broadsheet hairline-rule layout.

## Positive direction

- "Every element should earn its place. One thousand no's for every yes."
- Decide a token system first: 4–6 named colors, two typeface roles (distinctive display + refined body), explicit type scale, one signature element. Then build with it.
- Modern CSS: Grid, `text-wrap: pretty`, container queries where useful.
- When a project has a design system manifest, lift exact values — hex codes, spacing scales, font stacks — never approximations.

## When editing the critique rubric (`prompts/critique.ts`)

- Keep the six axes: hierarchy, typography, spacing/layout, color, craft ("AI sameness" check), brief fit.
- Issues must be concrete and actionable by an editor who cannot see the reviewer's reasoning ("Increase hero heading to ~64px", not "improve typography").
- axe-core findings are deterministic facts passed into the prompt — never ask the vision model to guess contrast ratios or ARIA problems.
- Reasoning before scoring; accept = "would ship as-is".

## Invariants the tests rely on

- The mock provider (`llm/mock.ts`) must keep its scenario contract: `unbuildable` brief → build-error first pass; `broken` brief → console-error first pass; `perfect` brief → immediate accept; otherwise reject-then-accept. Its React templates must compile with the real builder and reference no network resources.
- `parseGenerationResponse` expects a title line followed by path-annotated fences (` ```tsx src/App.tsx `) — keep the output contract in `prompts/system.ts` aligned with the parser and the builder's template (`pipeline/builder.ts`).
