---
name: design-quality
description: Rules for writing or modifying design-generation prompts, mock templates, and critique rubrics in Open Design. Use whenever touching packages/core/src/prompts/ or any code that produces or evaluates design HTML.
---

# Design quality (anti-slop) rules

Open Design's whole value is that generated designs do NOT look like default AI output. These rules mirror Claude Design's leaked system prompt and Anthropic's official `frontend-design` skill — keep them intact when editing prompts, and apply them yourself when authoring any HTML/CSS that ships as a template or example.

## The contract every generated artifact must satisfy

- One self-contained HTML5 document hosting a **Preact + HTM micro-app** (ADR-001): import map → esm.sh, components with props, `useState` for interactive regions, htm template literals (never JSX — there is no transpiler). Allowed externals: esm.sh, Tailwind Play CDN, Google Fonts. Must degrade gracefully offline.
- Responsive at 1440px and 375px; visible `:focus-visible` states; respects `prefers-reduced-motion`.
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

- The mock provider (`llm/mock.ts`) must keep its scenario contract: `broken` brief → console-error first pass; `perfect` brief → immediate accept; otherwise reject-then-accept. Its templates must reference no network resources — which is why they stay plain static HTML rather than Preact (the mock proves plumbing, not the artifact contract).
- `parseGenerationResponse` expects a title line followed by one ```html fence — keep the output contract in `prompts/system.ts` aligned with the parser.
