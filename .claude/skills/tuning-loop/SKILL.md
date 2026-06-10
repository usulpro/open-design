---
name: tuning-loop
description: The measurable analyze-and-tune cycle for Open Design's generation core — running evals, reading run telemetry, comparing model configs, tuning prompts and pipeline code. Use when asked to improve generation quality, compare/switch models, or tune prompts.
---

# Tuning loop

Full manual: [docs/EVALS.md](../../../docs/EVALS.md). Short version for working sessions:

## Cycle

1. **Baseline**: `pnpm --filter @open-design/core eval` (add `--provider mock` for a free plumbing check; real models cost money — start with `--briefs pricing --repeat 1`).
2. **Analyze**: read `.artifacts/evals/<ts>/report.md`; for anomalies open the raw `runs.jsonl` and the iteration screenshots (`data-*/projects/*/screenshots/rev-*-iter-*.png`) — they show exactly what the critic saw each pass.
3. **Change ONE thing**: a prompt in `packages/core/src/prompts/`, a model pair (`--configs "gen>critic"`), a loop cap, or deterministic code.
4. **Re-run the same command**, compare summary tables, keep or revert.

## Hard rules

- One variable per cycle; pin the critic model when comparing generators (the critic produces the score).
- The critic is gameable: any "improvement" must also survive looking at the final screenshots against `.claude/skills/design-quality/` rules.
- Judge on four numbers together: `avg score`, `accept rate`, `avg passes`, tokens — not score alone.
- `--repeat ≥ 2` for real models; mock is deterministic.
- Never delete `.artifacts/evals/*` mid-session — history is the comparison.
- After touching pipeline/prompt code, `pnpm test:core` must stay green before running paid evals.

## Where the knobs are

| Knob | File/env |
|---|---|
| generation prompt + anti-slop | `packages/core/src/prompts/system.ts` |
| rubric / acceptance bar | `packages/core/src/prompts/critique.ts` |
| model pairs | `GENERATOR_MODEL` / `CRITIC_MODEL` or `--configs` |
| iteration caps | `INNER_LOOP_MAX`, `VERIFIER_MAX_ITERATIONS` |
| benchmark briefs | `packages/core/evals/briefs.json` (extend, don't replace — history comparability) |
