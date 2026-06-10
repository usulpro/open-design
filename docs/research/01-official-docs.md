# Research: Claude Design — Official Sources

> Compiled 2026-06-11 from anthropic.com, support.claude.com, github.com/anthropics/skills.

## What Claude Design is

**Claude Design** is an **Anthropic Labs** product announced **April 17, 2026** (one day after Claude Opus 4.7):

> "a new Anthropic Labs product that lets you collaborate with Claude to create polished visual work like designs, prototypes, slides, one-pagers, and more."

- **Model:** "powered by our most capable vision model, Claude Opus 4.7."
- **Availability:** research preview for Pro / Max / Team / Enterprise.
- **Pricing:** metered independently from the rest of Claude — weekly allowance resetting every 7 days.
- **Six official use cases:** realistic prototypes; product wireframes and mockups; design explorations; pitch decks and presentations; marketing collateral; "frontier design" (voice, video, shaders, 3D, built-in AI).
- Positioning: aimed at "founders and product managers without a design background"; complements tools like Canva.

## UX flow (per official help center)

1. **Two-panel interface:** chat on the left, **canvas** on the right. User describes intent; Claude generates a working design on the canvas.
2. **Inputs:** text prompt; uploaded images/documents (DOCX, PPTX, XLSX); "point Claude at your codebase"; reference material attachable at any point.
3. **Iteration — four modes:** conversation, **inline comments** (targeted component-level changes), **direct edits**, and **custom sliders made by Claude**. Official guidance: comments for targeted changes; chat for structural changes, new sections, aesthetic shifts.
4. **Design system onboarding:** "Claude builds a design system for your team by reading your codebase and design files. Every project after that uses your colors, typography, and components automatically." Sources: code repo (e.g. React component library), screenshots, web flows, design files, even a PDF/PPTX. Covers **colors, typography, components, layout patterns**. Editable via "Remix".
5. **Output/export:** share as URL, save as folder, export to Canva / PDF / PPTX / .zip / **standalone HTML**.
6. **Code handoff:** "Claude packages everything into a **handoff bundle** that you can pass to **Claude Code** with a single instruction."

## Underlying mechanics (official + flagged third-party)

- **Official:** powered by the vision model Opus 4.7 ("substantially better vision", images up to ~3.75 MP, "pixel-perfect references", "more tasteful... producing higher-quality interfaces, slides, and docs").
- **Official (engineering blog, "Harness design for long-running application development", Mar 24 2026):** Anthropic's generator–evaluator harness for visual work — an **evaluator agent uses Playwright MCP**, "screenshotting and carefully studying the implementation before producing its assessment," with feedback looping back to the generator for **5–15 iterations**. This is the closest official description of the render→screenshot→critique loop.
- **Third-party (widely reported, not verbatim official):** "the model can take a screenshot of its own output, evaluate it, and iterate — the QA loop is built in"; the model is "wired up to see code and visual output at the same time."

## Official design-related Agent Skills (github.com/anthropics/skills)

Anthropic has not open-sourced a skill literally named "claude-design"; the skills below are the public reference implementations of its adjacent capabilities.

1. **canvas-design** — static visual art (PNG/PDF) via a two-step process: (1) write a named "design philosophy" (4–6 paragraphs, e.g. "Brutalist Joy"); (2) express it as code-rendered canvas. Key instructions: minimal text; "meticulously crafted... master-level execution"; mandatory refinement pass ("The user ALREADY said 'It isn't perfect enough'") — refine rather than add elements.
2. **web-artifacts-builder** — elaborate multi-component HTML artifacts. Stack: **React 18 + TypeScript + Vite + Tailwind + shadcn/ui**, bundled by Parcel into a single self-contained `bundle.html`. Notable: "To avoid what is often referred to as 'AI slop', avoid using excessive centered layouts, purple gradients, uniform rounded corners, and Inter font."
3. **frontend-design** — aesthetic direction: act as "the design lead at a small studio known for giving every client a visual identity that could not be mistaken for anyone else's." Calibrates against three known AI-default looks. Process: brainstorm → explore → plan → critique → build → critique again; produce a token system (4–6 named hex colors, 2+ typefaces, ASCII wireframes, one "signature" element). Directly relevant: **"Critique your own work as you build, taking screenshots if your environment supports it – a picture is worth 1000 tokens."**
4. **theme-factory** — 10 preset color/font themes + showcase; pick → apply; can generate custom themes.
5. **brand-guidelines** — template for applying a company brand (Anthropic's own palette: Dark #141413, Light #faf9f5, accents Orange #d97757, Blue #6a9bcc, Green #788c5d; Poppins headings, Lora body).

Adjacent: **algorithmic-art**, **webapp-testing** (Playwright-based), production docx/pdf/pptx/xlsx skills.

## Sources

- https://www.anthropic.com/news/claude-design-anthropic-labs
- https://www.anthropic.com/news/claude-opus-4-7
- https://www.anthropic.com/news/claude-for-creative-work
- https://www.anthropic.com/engineering/harness-design-long-running-apps
- https://support.claude.com/en/articles/14604416-get-started-with-claude-design
- https://support.claude.com/en/articles/14604397-set-up-your-design-system-in-claude-design
- https://support.claude.com/en/articles/14667344-claude-design-subscription-usage-and-pricing
- https://support.claude.com/en/articles/14604406-claude-design-admin-guide-for-team-and-enterprise-plans
- https://github.com/anthropics/skills
- https://techcrunch.com/2026/04/17/anthropic-launches-claude-design-a-new-product-for-creating-quick-visuals/
- https://newsletter.victordibia.com/p/how-good-is-anthropics-claude-design
