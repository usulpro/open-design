/**
 * Eval harness — the measurable half of the tuning loop (docs/EVALS.md).
 *
 * Runs the real pipeline (real renderer, real screenshots) over a fixed brief
 * set for one or more model configurations and reports score / acceptance /
 * iterations / tokens / latency per cell, so prompt and model changes can be
 * compared on numbers instead of vibes.
 *
 * Usage (from repo root):
 *   pnpm --filter @open-design/core eval                                   # current env config
 *   pnpm --filter @open-design/core eval -- --provider mock               # keyless harness self-test
 *   pnpm --filter @open-design/core eval -- --provider openrouter \
 *     --configs "deepseek/deepseek-chat>google/gemini-2.5-flash,moonshotai/kimi-k2>qwen/qwen3-vl" \
 *     --briefs saas-landing,pricing --repeat 2
 *
 * Config syntax: "generatorModel>criticModel" (comma-separated list).
 * Reports land in .artifacts/evals/<timestamp>/ (report.md + report.json + raw runs).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, loadDotenv, type CoreConfig } from '../src/config.js';
import { createProvider } from '../src/llm/index.js';
import { RunLog, type RunRecord } from '../src/metrics.js';
import { ViteArtifactBuilder } from '../src/pipeline/builder.js';
import { runPipeline } from '../src/pipeline/pipeline.js';
import { Renderer } from '../src/pipeline/renderer.js';
import { ProjectStore } from '../src/storage.js';

interface Brief {
  id: string;
  brief: string;
}

interface EvalCell {
  config: string;
  briefId: string;
  repeat: number;
  record: RunRecord;
}

function parseArgs(argv: string[]) {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i !== -1 ? argv[i + 1] : undefined;
  };
  return {
    provider: get('--provider'),
    configs: get('--configs'),
    briefs: get('--briefs'),
    repeat: Number(get('--repeat') ?? 1),
    out: get('--out'),
  };
}

async function main() {
  loadDotenv();
  const args = parseArgs(process.argv.slice(2));
  const base = loadConfig({ ...process.env, ...(args.provider ? { LLM_PROVIDER: args.provider } : {}) });

  const allBriefs = JSON.parse(
    await fs.readFile(path.join(import.meta.dirname, '../evals/briefs.json'), 'utf8'),
  ) as Brief[];
  const briefFilter = args.briefs?.split(',').map((s) => s.trim());
  const briefs = briefFilter ? allBriefs.filter((b) => briefFilter.includes(b.id)) : allBriefs;
  if (briefs.length === 0) throw new Error(`No briefs matched: ${args.briefs}`);

  const modelConfigs: Array<{ label: string; generatorModel: string; criticModel: string }> = args.configs
    ? args.configs.split(',').map((pair) => {
        const [generator, critic] = pair.split('>').map((s) => s.trim());
        if (!generator || !critic) throw new Error(`Bad --configs entry "${pair}" (expected "generator>critic")`);
        return { label: `${generator} > ${critic}`, generatorModel: generator, criticModel: critic };
      })
    : [{ label: `${base.generatorModel} > ${base.criticModel}`, generatorModel: base.generatorModel, criticModel: base.criticModel }];

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const root = path.resolve(import.meta.dirname, '../../..');
  const outDir = args.out ? path.resolve(args.out) : path.join(root, '.artifacts/evals', stamp);
  await fs.mkdir(outDir, { recursive: true });

  console.log(`eval: provider=${base.llmProvider}, ${modelConfigs.length} config(s) × ${briefs.length} brief(s) × ${args.repeat} repeat(s)`);
  console.log(`eval: output → ${outDir}\n`);

  const renderer = new Renderer();
  const builder = new ViteArtifactBuilder();
  const cells: EvalCell[] = [];

  try {
    for (const [ci, mc] of modelConfigs.entries()) {
      const dataDir = path.join(outDir, `data-${ci}`);
      const config: CoreConfig = { ...base, dataDir, generatorModel: mc.generatorModel, criticModel: mc.criticModel };
      const provider = createProvider(config);
      const store = new ProjectStore(dataDir);
      const runLog = new RunLog(dataDir);

      for (const brief of briefs) {
        for (let r = 0; r < args.repeat; r++) {
          const started = Date.now();
          const project = await store.createProject(`eval-${brief.id}-${r}`);
          let failed: string | null = null;
          // skipQuiz: an eval cell must always produce an artifact, never a quiz.
          for await (const event of runPipeline(
            { config, provider, builder, renderer, store, runLog },
            project.id,
            { prompt: brief.brief, skipQuiz: true },
          )) {
            if (event.type === 'error') failed = event.error;
          }
          const record = (await runLog.readAll()).at(-1)!;
          cells.push({ config: mc.label, briefId: brief.id, repeat: r, record });
          const score = record.scores.at(-1) ?? 0;
          console.log(
            `  [${mc.label}] ${brief.id}#${r}: ${failed ? `ERROR ${failed}` : `score ${score}/10, accepted=${record.accepted}, ${record.verifierIterations} pass(es), ${Math.round((Date.now() - started) / 1000)}s, tokens ${record.tokens.input}/${record.tokens.output}`}`,
          );
        }
      }
    }
  } finally {
    await renderer.close();
  }

  const report = buildReport(cells);
  await fs.writeFile(path.join(outDir, 'report.json'), JSON.stringify({ cells, summary: report.summary }, null, 2));
  await fs.writeFile(path.join(outDir, 'report.md'), report.markdown);
  console.log('\n' + report.markdown);
  console.log(`Raw runs: ${outDir}/data-*/runs.jsonl · screenshots in data-*/projects/*/screenshots/`);
}

function buildReport(cells: EvalCell[]) {
  const byConfig = new Map<string, EvalCell[]>();
  for (const cell of cells) {
    byConfig.set(cell.config, [...(byConfig.get(cell.config) ?? []), cell]);
  }

  const lines: string[] = [
    '# Eval report',
    '',
    '| config | brief | score | accepted | passes | inner fixes | tokens in/out | duration |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const cell of cells) {
    const m = cell.record;
    lines.push(
      `| ${cell.config} | ${cell.briefId}#${cell.repeat} | ${m.error ? '—' : `${m.scores.at(-1) ?? 0}/10`} | ${m.error ? `ERR` : m.accepted} | ${m.verifierIterations} | ${m.innerLoopRounds} | ${m.tokens.input}/${m.tokens.output} | ${(m.durationMs / 1000).toFixed(1)}s |`,
    );
  }

  const summary = [...byConfig.entries()].map(([config, group]) => {
    const ok = group.filter((c) => !c.record.error);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    return {
      config,
      runs: group.length,
      errors: group.length - ok.length,
      avgScore: Number(avg(ok.map((c) => c.record.scores.at(-1) ?? 0)).toFixed(2)),
      acceptRate: Number(avg(ok.map((c) => (c.record.accepted ? 1 : 0))).toFixed(2)),
      avgPasses: Number(avg(ok.map((c) => c.record.verifierIterations)).toFixed(2)),
      avgDurationS: Number(avg(ok.map((c) => c.record.durationMs / 1000)).toFixed(1)),
      totalTokens: {
        input: ok.reduce((a, c) => a + c.record.tokens.input, 0),
        output: ok.reduce((a, c) => a + c.record.tokens.output, 0),
      },
    };
  });

  lines.push('', '## Summary', '', '| config | runs | errors | avg score | accept rate | avg passes | avg duration | tokens in/out |', '|---|---|---|---|---|---|---|---|');
  for (const s of summary) {
    lines.push(
      `| ${s.config} | ${s.runs} | ${s.errors} | ${s.avgScore} | ${s.acceptRate} | ${s.avgPasses} | ${s.avgDurationS}s | ${s.totalTokens.input}/${s.totalTokens.output} |`,
    );
  }

  return { summary, markdown: lines.join('\n') + '\n' };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
