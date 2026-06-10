import { nanoid } from 'nanoid';
import type { Artifact, GenerateEvent, IterationRecord } from '@open-design/shared';
import type { CoreConfig } from '../config.js';
import type { GenerationContext, GenerationResult, LlmProvider } from '../llm/types.js';
import type { RunLog, RunRecord } from '../metrics.js';
import type { ProjectStore } from '../storage.js';
import type { ArtifactRenderer } from './renderer.js';

export interface PipelineDeps {
  config: Pick<CoreConfig, 'innerLoopMax' | 'verifierMaxIterations'>;
  provider: LlmProvider;
  renderer: ArtifactRenderer;
  store: ProjectStore;
  /** Telemetry sink; optional so unit tests can omit it. */
  runLog?: RunLog;
}

/**
 * The Claude Design harness, reproduced (ADR-002):
 *   1. context assembly  2. generate  3. inner console-error loop (`done`)
 *   4. verifier loop (`fork_verifier_agent`): screenshot → axe → vision critique
 *   5. persist artifact + messages + run telemetry, emitting GenerateEvent at every step.
 */
export async function* runPipeline(
  deps: PipelineDeps,
  projectId: string,
  prompt: string,
): AsyncGenerator<GenerateEvent> {
  const { config, provider, renderer, store, runLog } = deps;

  const project = await store.getProject(projectId);
  if (!project) {
    yield { type: 'error', error: `Project ${projectId} not found` };
    return;
  }

  const startedAt = Date.now();
  const metrics: RunRecord = {
    runId: nanoid(10),
    ts: new Date().toISOString(),
    projectId,
    artifactId: null,
    brief: prompt,
    provider: provider.name,
    generatorModel: provider.models.generator,
    criticModel: provider.models.critic,
    innerLoopRounds: 0,
    verifierIterations: 0,
    scores: [],
    accepted: false,
    axeViolations: 0,
    htmlBytes: 0,
    generationCalls: 0,
    critiqueCalls: 0,
    tokens: { input: 0, output: 0 },
    durationMs: 0,
    error: null,
  };
  const countUsage = (result: { usage?: { inputTokens: number; outputTokens: number } }) => {
    metrics.tokens.input += result.usage?.inputTokens ?? 0;
    metrics.tokens.output += result.usage?.outputTokens ?? 0;
  };
  const generate = async (ctx: GenerationContext): Promise<GenerationResult> => {
    const result = await provider.generateHtml(ctx);
    metrics.generationCalls++;
    countUsage(result);
    return result;
  };

  await store.appendMessage(projectId, { role: 'user', content: prompt });
  const history = await store.getMessages(projectId);
  const designSystem = await store.getDesignSystem(projectId);
  const previous = await store.getLatestArtifact(projectId);

  const baseCtx: GenerationContext = {
    brief: prompt,
    history,
    designSystem,
    previousHtml: previous?.html,
  };

  const iterations: IterationRecord[] = [];

  try {
    yield { type: 'status', message: previous ? 'Editing the current design…' : 'Generating design…' };
    let { html, title } = await generate(baseCtx);
    yield { type: 'html', html, partial: false };

    // Inner loop — clone of the `done` tool: render, return console errors, fix.
    yield { type: 'status', message: 'Rendering…' };
    let render = await renderer.render(html);
    for (let round = 0; render.consoleErrors.length > 0 && round < config.innerLoopMax; round++) {
      metrics.innerLoopRounds++;
      yield { type: 'status', message: `Fixing ${render.consoleErrors.length} console error(s)…` };
      ({ html, title } = await generate({ ...baseCtx, previousHtml: html, consoleErrors: render.consoleErrors }));
      yield { type: 'html', html, partial: false };
      render = await renderer.render(html);
    }

    // Verifier loop — clone of `fork_verifier_agent`: silent on pass, iterate on rejection.
    for (let iteration = 0; iteration < config.verifierMaxIterations; iteration++) {
      const started = Date.now();
      yield { type: 'status', message: `Reviewing design (pass ${iteration + 1})…` };
      const critique = await provider.critique({
        brief: prompt,
        html,
        screenshots: render.screenshots,
        axeViolations: render.axeViolations,
        iteration,
      });
      metrics.critiqueCalls++;
      countUsage(critique);
      metrics.scores.push(critique.score);

      const screenshotName = `pending-iter-${iteration}-desktop.png`;
      const screenshotPath = await store.saveScreenshot(projectId, screenshotName, render.screenshots.desktop);
      const record: IterationRecord = {
        index: iteration,
        screenshotPath,
        critique: { score: critique.score, accept: critique.accept, issues: critique.issues, summary: critique.summary },
        durationMs: Date.now() - started,
      };
      iterations.push(record);
      yield { type: 'iteration', iteration: record };
      yield { type: 'critique', critique: record.critique! };

      if (critique.accept) break;
      if (iteration === config.verifierMaxIterations - 1) break;

      yield { type: 'status', message: `Applying ${critique.issues.length} reviewer fix(es)…` };
      ({ html, title } = await generate({ ...baseCtx, previousHtml: html, critiqueIssues: critique.issues }));
      yield { type: 'html', html, partial: false };
      render = await renderer.render(html);
      // Console regressions introduced by the fix get one cheap repair pass.
      if (render.consoleErrors.length > 0) {
        metrics.innerLoopRounds++;
        ({ html, title } = await generate({ ...baseCtx, previousHtml: html, consoleErrors: render.consoleErrors }));
        render = await renderer.render(html);
      }
    }

    // Screenshots were saved before the revision number existed; re-key them now.
    const revisionId = `rev-${String((previousRevision(await store.getLatestArtifact(projectId))) + 1).padStart(4, '0')}`;
    await renameIterationScreenshots(store, projectId, revisionId, iterations);
    const artifact = await store.saveArtifact(projectId, { html, title, iterations });
    await store.saveScreenshot(projectId, `${artifact.id}-desktop.png`, render.screenshots.desktop);
    await store.saveScreenshot(projectId, `${artifact.id}-mobile.png`, render.screenshots.mobile);

    const lastCritique = iterations.at(-1)?.critique;
    const message = await store.appendMessage(projectId, {
      role: 'assistant',
      content: assistantSummary(title, iterations, lastCritique?.summary),
      artifactId: artifact.id,
    });

    metrics.artifactId = artifact.id;
    metrics.verifierIterations = iterations.length;
    metrics.accepted = lastCritique?.accept ?? false;
    metrics.axeViolations = render.axeViolations.length;
    metrics.htmlBytes = Buffer.byteLength(html, 'utf8');

    yield { type: 'done', artifact, message };
  } catch (err) {
    metrics.error = err instanceof Error ? err.message : String(err);
    yield { type: 'error', error: metrics.error };
  } finally {
    metrics.durationMs = Date.now() - startedAt;
    metrics.verifierIterations = iterations.length;
    await runLog?.append(metrics).catch(() => {});
  }
}

function previousRevision(latest: Artifact | null): number {
  return latest?.revision ?? 0;
}

async function renameIterationScreenshots(
  store: ProjectStore,
  projectId: string,
  revisionId: string,
  iterations: IterationRecord[],
): Promise<void> {
  for (const record of iterations) {
    if (!record.screenshotPath) continue;
    const pendingName = record.screenshotPath.split('/').pop()!;
    const finalName = pendingName.replace(/^pending-/, `${revisionId}-`);
    const png = await store.readScreenshot(projectId, pendingName);
    if (png) {
      record.screenshotPath = await store.saveScreenshot(projectId, finalName, png);
    }
  }
}

function assistantSummary(title: string, iterations: IterationRecord[], critiqueSummary?: string): string {
  const passes = iterations.length;
  const accepted = iterations.at(-1)?.critique?.accept;
  const verdict = accepted
    ? `accepted by the design reviewer after ${passes} pass(es)`
    : `delivered after ${passes} review pass(es) (iteration cap reached)`;
  return `**${title}** — ${verdict}.${critiqueSummary ? `\n\n> ${critiqueSummary}` : ''}`;
}
