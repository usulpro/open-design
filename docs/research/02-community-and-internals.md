# Research: Claude Design — Community Knowledge & Internals

> Compiled 2026-06-11 from hands-on reviews, HN threads, and the leaked system prompt.

## UX details from real usage

1. **Project creation**: name a project, pick a design type — high-fidelity prototype, slides, templates, or blank. Projects inherit the org's design system.
2. **Context acquisition (headline feature)**: during onboarding Claude reads codebase / CSS / design files (GitHub link, uploads, screenshots, DOCX/PPTX/XLSX) and builds a persistent, org-scoped design system. Confirmed (Victor Dibia): it ingested a site's CSS and reconstructed pages at high fidelity using real design tokens.
3. **Generation**: prompt → optional clarifying-question "quiz" → first version rendered as **live HTML on a canvas** (not static images). Chat shows collapsible tool-call steps like Claude Code, with live preview alongside.
4. **Iteration — four modes**:
   - chat for broad changes;
   - **element-level inline comments**: hover highlights an element, drop a Google-Docs-style note, Claude works on just that element (MacStories: the standout feature);
   - **Edit button** for direct canvas manipulation — every manual edit silently triggers a background regeneration "to apply the edit through code";
   - **custom "Tweak" sliders** Claude generates per-design — "taking the existing generated artefact, parameterising it… exposing a pseudo-WYSIWYG for the parameters" (HN).
5. **Export/handoff**: ZIP, PDF, PPTX, standalone HTML, Canva, shareable URLs, and a structured **handoff bundle for Claude Code**. The Design↔Code integration is one-way.

**Pain points**: stingy separate metering; manual edits burn tokens; comment persistence bugs; pixel-level work still faster in Figma; "AI sameness" critique of output homogeneity.

## Internal architecture (leaked system prompt)

The system prompt leaked within a day of launch (gist by mcrowe; elder-plinius/CL4R1T4S; asgeirtj/system_prompts_leaks). It reveals a Claude Code-style agentic harness specialized for design:

**Tools**: `read_file`, `list_files`, `copy_files`, `view_image`, `write_file` (with `asset` param to surface deliverables), `run_script`, `questions_v2` (the "quiz"), `todo`, `snip`, `show_to_user`, `copy_starter_component` (`deck_stage.js`, `design_canvas.jsx`), GitHub tools, `web_fetch`/`web_search`, `invoke_skill`, and crucially **`done` + `fork_verifier_agent`**.

**The visual feedback loop** — Claude does *not* loop on its own screenshots by default:

- "When you're finished, call `done` with the HTML file path. It opens the file in the user's tab bar **and returns any console errors**. If there are errors, fix them and call `done` again."
- Once clean: "call `fork_verifier_agent`. It **spawns a background subagent with its own iframe** to do thorough checks (**screenshots, layout, JS probing**). **Silent on pass; only wakes you if something's wrong.**"

So: main agent writes HTML/CSS/JS → `done` gives a **cheap console-error inner loop** → an asynchronous **verifier subagent** renders the artifact, takes screenshots, runs layout probes, and analyzes them with Opus 4.7 vision (2576px-wide images), interrupting the main agent only on failure. The "silent verifier" saves tokens vs. naive screenshot-every-step loops.

**Design quality techniques in the prompt**: mandatory design-context acquisition ("You MUST spend time trying to acquire design context" — "lift exact values: hex codes, spacing scales, font stacks, border radii"); copy assets locally; taste rules — "every element should earn its place," "one thousand no's for every yes"; avoid gradient abuse, emoji, "overused font families (Inter, Roboto, Arial)"; modern CSS (Grid, `text-wrap: pretty`); versioned file copies (v2, v3) for revisions; persistent project instructions via CLAUDE.md.

**Skills (lazy-loaded via `invoke_skill`)**: Animated video, Interactive prototype, Make a deck, Make tweakable (sliders), Frontend design, Wireframe, Export as PPTX, Create design system, Save as PDF, Save as standalone HTML, Send to Canva, Handoff to Claude Code.

## Comparable architectures

- **Figma Make**: Sonnet 4.5.
- **Google Stitch**: intent parser → JSON-schema layout generator → theme tokenizer → canvas renderer → export engine, with a **design.md** markdown design-system manifest injected into every prompt — the pattern most worth copying.
- **Lovable / Bolt**: live-iframe-preview + real-time code-edit; Bolt runs in WebContainer; context engineering + guardrails over raw model.
- **Existing OSS clones**: nexu-io/open-design (Apache-2.0; agent-CLI spawner + SKILL.md + DESIGN.md with 150 pre-built systems; srcdoc iframe preview; export via headless Chrome + FFmpeg); OpenCoworkAI/open-codesign (MIT, multi-model, click-to-edit); abi/screenshot-to-code; openv0.
- **Research**: UI2Code^N (arXiv 2511.08195) formalizes the loop — "code generation embedded in a closed-loop process of execution, visual inspection, and iterative refinement driven by rendered visual feedback".

## Distilled clone recipe

1. Agent harness with file tools writing plain HTML/CSS/JS;
2. A design.md/DESIGN.md token manifest extracted from the user's references, injected every turn;
3. Cheap inner loop = render in sandboxed iframe/headless browser, pipe console errors back;
4. Expensive outer loop = background verifier taking Playwright screenshots into a vision model, silent-on-pass;
5. Lazy-loaded skills for decks/sliders/export;
6. Parameterize the finished artifact (CSS variables) to expose tweak sliders;
7. Structured handoff bundle for a coding agent.

## Sources

- Leaked prompt: https://gist.github.com/mcrowe/9da081f52e0740886d39e730852dba49 · https://github.com/elder-plinius/CL4R1T4S/blob/main/ANTHROPIC/Claude-Design-Sys-Prompt.txt
- Hands-ons: https://www.macstories.net/stories/hands-on-with-anthropic-labs-claude-design-preview/ · https://newsletter.victordibia.com/p/how-good-is-anthropics-claude-design · https://www.xda-developers.com/claude-design-is-the-best-feature-anthropics-launched-in-a-while-but-it-has-some-serious-limitations/ · https://www.banani.co/blog/claude-design-review
- Analysis: https://samhenri.gold/blog/20260418-claude-design/ · https://martinalderson.com/posts/figmas-woes-compound-with-claude-design/
- HN: https://news.ycombinator.com/item?id=47806725 · id=48140859 · id=48128003 · id=47820425
- Clones: https://github.com/nexu-io/open-design · https://github.com/OpenCoworkAI/open-codesign · https://github.com/x1xhlol/system-prompts-and-models-of-ai-tools
- Research: https://arxiv.org/html/2511.08195v3 · https://arxiv.org/html/2507.22827v1
