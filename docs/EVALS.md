# Evals & the tuning loop

Open Design's core is tuned through a measurable cycle, not vibes (ADR-011). This doc is the operating manual — written for coding agents as much as for humans.

## The loop

```
 ┌──────────────────────────────────────────────────────────────┐
 │ 1. BASELINE   pnpm --filter @open-design/core eval [...]     │
 │ 2. ANALYZE    report.md + runs.jsonl + iteration screenshots │
 │ 3. CHANGE     exactly ONE thing:                             │
 │                 · a prompt (core/src/prompts/)               │
 │                 · a model pair (--configs)                   │
 │                 · deterministic code (renderer, parser,      │
 │                   loop caps, axe handling)                   │
 │ 4. RE-RUN     same eval command                              │
 │ 5. COMPARE    summary tables side by side → keep or revert   │
 └──────────────────────────────────────────────────────────────┘
```

## Instruments

### 1. Run telemetry — `<dataDir>/runs.jsonl`

Every pipeline run (dev server, e2e, evals) appends one `RunRecord` line:

| Field | Meaning |
|---|---|
| `generatorModel` / `criticModel` / `provider` | what produced this run — keeps experiments attributable |
| `scores` | critique score per verifier pass, in order; `scores.at(-1)` belongs to the delivered artifact |
| `accepted` | verifier accepted (vs. iteration cap reached — a key quality signal) |
| `innerLoopRounds` | console-error fix rounds (generator reliability signal) |
| `generationCalls` / `critiqueCalls` / `tokens` | cost profile |
| `axeViolations` | accessibility debt of the delivered artifact |
| `durationMs`, `htmlBytes`, `error` | latency, size, failures |

Iteration screenshots (`rev-XXXX-iter-N-desktop.png`) sit next to each project in `screenshots/` — the visual trail of what the critic saw at every pass.

### 2. Eval harness — `pnpm --filter @open-design/core eval`

Fixed brief set (`packages/core/evals/briefs.json`: saas-landing, dashboard, portfolio, pricing, event) × model configs through the **real pipeline with real rendering**. Output: `.artifacts/evals/<ts>/report.md` (+ `report.json`, raw `runs.jsonl`, all screenshots).

```bash
# Harness self-test, free, no key (validates plumbing, not taste):
pnpm --filter @open-design/core eval -- --provider mock

# Current env config over all briefs:
pnpm --filter @open-design/core eval

# Model matrix on OpenRouter (generator>critic pairs):
pnpm --filter @open-design/core eval -- --provider openrouter \
  --configs "deepseek/deepseek-chat>google/gemini-2.5-flash,moonshotai/kimi-k2>google/gemini-2.5-flash" \
  --repeat 2

# Quick iteration on one brief while tuning a prompt:
pnpm --filter @open-design/core eval -- --briefs pricing --repeat 3
```

## Methodology rules (agents: follow these)

1. **Change one variable per cycle.** A prompt edit and a model swap in the same run are unattributable.
2. **Pin the critic when comparing generators.** The score comes from the critic; varying both invalidates the comparison.
3. **The critic is gameable** — a prompt change that raises scores must also survive your own eyes: open the final screenshots and judge against `.claude/skills/design-quality/` before declaring victory. Score up + screenshots worse = the critique prompt regressed, not the generator improving.
4. **`--repeat ≥ 2` for real models** — single runs are noise. Mock runs are deterministic, repeat is pointless there.
5. **Watch `accepted` and `innerLoopRounds`, not just score.** A generator that needs 3 passes and 2 console fixes to reach 8/10 is worse than one that opens at 8/10.
6. **Real-model evals cost money.** Briefs × configs × repeats × (1 generation + ~2 critiques + fixes). Start with `--briefs pricing --repeat 1` to smoke a new model pair, widen only when it's promising.
7. **Reports are append-only history** — never delete `.artifacts/evals/*` during a tuning session; the comparison IS the artifact.

## What to tune

- **Generation prompt** (`core/src/prompts/system.ts`): output contract, anti-slop rules, design-system injection.
- **Critique prompt/rubric** (`core/src/prompts/critique.ts`): rubric axes, acceptance bar, JSON shape.
- **Model pairs** (env / `--configs`): cheap generator + strong vision critic is the expected sweet spot (ADR-010).
- **Loop caps** (`INNER_LOOP_MAX`, `VERIFIER_MAX_ITERATIONS`): with cheap models, more iterations is the lever that compensates taste — try 5–8.
- **Deterministic code**: HTML extraction (`parseGenerationResponse`), axe tag set, renderer wait strategy, screenshot viewports.
