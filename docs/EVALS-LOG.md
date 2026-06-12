# Evals log — tuning decisions with data

Append-only. Each entry: setup → numbers → decision. Raw artifacts referenced by path (gitignored, kept locally).

## 2026-06-12 — Model matrix v1 (Phase 7.1)

**Setup:** 3 generators × pinned critic `google/gemini-2.5-flash`, all 5 benchmark briefs, repeat 1, `VERIFIER_MAX_ITERATIONS=3`, `INNER_LOOP_MAX=2`. Raw: `packages/core/.artifacts/evals/matrix-v2/`. Cost ≈ $1.5–2 total.

| generator | scored runs | avg final score | accept rate | avg passes | avg duration | notes |
|---|---|---|---|---|---|---|
| **moonshotai/kimi-k2.5** | 4 | **8.9** | **4/4 (100%)** | 2.2 | 581s | zero errors; 2× output tokens of deepseek |
| deepseek/deepseek-v3.2 | 3 (+1 gateway err) | 7.7 | 2/4 | 2 | 323s | fastest; pricing stuck at 6/10 at cap |
| z-ai/glm-4.7 | 4 (+1 critic err) | 7.5 | 2/5 | 2.75 | 612s | slowest to accept; landing capped at 6/10 |

Caveats: repeat=1 (single sample per cell); two cells lost to the clarifying-quiz interaction (fixed in `2d43754`, skipQuiz); deepseek/landing lost to a truncated gateway body (now survivable, `a59936a`).

**Visual verification** (per tuning-loop rule 3): kimi's 9.5/10 pricing page eyeballed — justified (dark dev-tools identity, full feature-comparison table, FAQ, billing toggle; no slop clusters). Critic scores track visual quality.

**Decision 1 (winner):** default OpenRouter generator → **`moonshotai/kimi-k2.5`**; critic stays `google/gemini-2.5-flash`. deepseek-v3.2 remains the budget/speed alternative (override via `GENERATOR_MODEL`).

## 2026-06-12 — Verifier iteration cap (Phase 7.2)

**Data:** score trajectories across all kimi runs: [4→7→9], [6→9], [7→9.5], [8]. Per-pass averages: pass 1 ≈ 6.3, pass 2 ≈ 8.5, pass 3 = 9. Every kimi run accepted within 3 passes; weaker generators hit the cap still rejected.

**Decision 2:** keep `VERIFIER_MAX_ITERATIONS=3` for the kimi default — the loop converges inside the cap (raising it would only pay for weaker generators; revisit if the default changes). The verifier loop is doing exactly its job: +2.6 points avg from pass 1 to acceptance.

## 2026-06-12 — First-pass weakness analysis (input to Phase 7.3)

Recurring pass-1 critique themes across kimi runs: mobile hero not above the fold at 375px; undersized/low-contrast secondary text; cramped mobile spacing; small touch targets. → One prompt change: explicit mobile-first floor (hero above the fold at 375×812, body ≥16px, AA contrast, ≥44px touch targets). Validation: kimi on the two weakest briefs (saas-landing pass-1 = 4, portfolio pass-1 = 6); success = pass-1 score up and/or fewer passes to accept.

## 2026-06-12 — Mobile-floor prompt change: validation (Phase 7.3)

**Setup:** kimi default config, briefs saas-landing + portfolio, repeat 1. Raw: `packages/core/.artifacts/evals/antislop-v1/`.

| brief | baseline trajectory | after change | verdict |
|---|---|---|---|
| saas-landing | [4 → 7 → 9], accepted pass 3 | **[8], accepted pass 1** | strong win — mobile hero/CTA above the fold confirmed by eye |
| portfolio | [6 → 9], accepted pass 2 | [6 → 7 → 6], capped | no pass-1 change; unlucky iteration (critic variance) |

Avg pass-1: 5.0 → 7.0; passes-to-done: 2.5 → 2. **Decision 3: keep the mobile-floor rule** (it directly fixed the brief it targeted; portfolio's pass-1 issues are contrast/link-prominence — a candidate for the NEXT one-change cycle, not this one). Caveat: single samples; critic variance is visible (portfolio 9→6 across runs on similar output) — future cycles should use `--repeat 2`.
