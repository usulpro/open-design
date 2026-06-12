import { nanoid } from 'nanoid';
import type { Artifact, GenerateEvent, IterationRecord } from '@open-design/shared';
import type { CoreConfig } from '../config.js';
import type { GenerationContext, GenerationResult, LlmProvider } from '../llm/types.js';
import type { RunLog, RunRecord } from '../metrics.js';
import type { ProjectStore } from '../storage.js';
import type { ArtifactBuilder, SourceFiles } from './builder.js';
import type { ArtifactRenderer, RenderResult } from './renderer.js';

export interface PipelineDeps {
  config: Pick<CoreConfig, 'innerLoopMax' | 'verifierMaxIterations'>;
  provider: LlmProvider;
  builder: ArtifactBuilder;
  renderer: ArtifactRenderer;
  store: ProjectStore;
  /** Telemetry sink; optional so unit tests can omit it. */
  runLog?: RunLog;
}

/**
 * The Claude Design harness, reproduced (ADR-002), with the React compile step
 * (ADR-001 v2):
 *   1. context assembly   2. generate React source   3. vite build
 *      (build-fix loop)   4. inner console-error loop (`done`)
 *   5. verifier loop (`fork_verifier_agent`): screenshot → axe → vision critique
 *   6. persist artifact + messages + run telemetry, emitting GenerateEvent throughout.
 */
export interface GenerateRequestOptions {
  prompt: string;
  target?: { selector: string; text?: string };
  answers?: Array<{ question: string; answer: string }>;
  /** Suppress the clarifying quiz (evals/automation must always produce an artifact). */
  skipQuiz?: boolean;
}

export async function* runPipeline(
  deps: PipelineDeps,
  projectId: string,
  request: string | GenerateRequestOptions,
): AsyncGenerator<GenerateEvent> {
  const { config, provider, builder, renderer, store, runLog } = deps;
  const { prompt: rawPrompt, target, answers, skipQuiz } = typeof request === 'string' ? { prompt: request } : request;
  let prompt = rawPrompt;

  const project = await store.getProject(projectId);
  if (!project) {
    yield { type: 'error', error: `Project ${projectId} not found` };
    return;
  }

  // Element-targeted comment → scoped instruction (Claude Design inline comments).
  if (target?.selector) {
    prompt = `Change ONLY the element matching CSS selector "${target.selector}"${
      target.text ? ` (current text: "${target.text}")` : ''
    }. Requested change: ${prompt}\nMake a minimal targeted edit; leave every other element untouched.`;
  }

  // Quiz answers enrich the brief (and suppress re-quizzing).
  if (answers?.length) {
    prompt = `${prompt}\n\nClarifications from the user:\n${answers
      .map((a) => `- ${a.question} → ${a.answer}`)
      .join('\n')}`;
  }

  // Clarifying-question quiz (clone of `questions_v2`): only before the FIRST
  // generation, never for targeted edits or answered briefs. A quiz ends the
  // stream — the client re-sends the prompt with answers.
  if (!skipQuiz && !target && !answers?.length && !(await store.getLatestArtifact(projectId))) {
    const questions = await provider.clarify(prompt).catch(() => null);
    if (questions?.length) {
      await store.appendMessage(projectId, { role: 'user', content: prompt });
      await store.appendMessage(projectId, {
        role: 'assistant',
        content: `Before I design this, a couple of questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
      });
      yield { type: 'quiz', questions };
      return;
    }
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
    buildFixRounds: 0,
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
  /**
   * Generation with live progress: real models take 30–90s per pass, so we
   * poll the streamed character count and surface it as status events
   * (yielding from inside the onChunk callback isn't possible in a generator).
   */
  const generate = async function* (ctx: GenerationContext): AsyncGenerator<GenerateEvent, GenerationResult> {
    let chars = 0;
    let settled = false;
    // Settle into a value, never a rejection: the promise sits unawaited while
    // we poll, and a bare rejection there kills the process (unhandledRejection).
    const promise: Promise<{ ok: true; result: GenerationResult } | { ok: false; err: unknown }> = provider
      .generateHtml(ctx, (text) => {
        chars += text.length;
      })
      .then(
        (result) => ({ ok: true as const, result }),
        (err: unknown) => ({ ok: false as const, err }),
      )
      .finally(() => {
        settled = true;
      });
    while (!settled) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (!settled) yield { type: 'status', message: `Writing code… ${(chars / 1000).toFixed(1)}k chars` };
    }
    const outcome = await promise;
    if (!outcome.ok) throw outcome.err instanceof Error ? outcome.err : new Error(String(outcome.err));
    metrics.generationCalls++;
    countUsage(outcome.result);
    if (chars > 0) yield { type: 'status', message: `Writing code… done (${(chars / 1000).toFixed(1)}k chars)` };
    return outcome.result;
  };

  await store.appendMessage(projectId, { role: 'user', content: prompt });
  const history = await store.getMessages(projectId);
  const designSystem = await store.getDesignSystem(projectId);
  const previous = await store.getLatestArtifact(projectId);

  const baseCtx: GenerationContext = {
    brief: prompt,
    history,
    designSystem,
    previousSource: previous?.source,
  };

  const iterations: IterationRecord[] = [];

  /** Generate (or re-generate with feedback) and compile, fixing build errors. */
  const generateAndBuild = async function* (
    ctx: GenerationContext,
  ): AsyncGenerator<GenerateEvent, { files: SourceFiles; html: string; title: string }> {
    let { files, title } = yield* generate(ctx);
    let built = await builder.build(files);
    for (let round = 0; !built.ok && round < config.innerLoopMax; round++) {
      metrics.buildFixRounds++;
      yield { type: 'status', message: `Fixing ${built.errors.length} build error(s)…` };
      ({ files, title } = yield* generate({ ...ctx, previousSource: files, buildErrors: built.errors }));
      built = await builder.build(files);
    }
    if (!built.ok) {
      throw new Error(`Artifact failed to build after ${config.innerLoopMax} fix round(s):\n${built.errors.join('\n')}`);
    }
    yield { type: 'html', html: built.html, partial: false };
    return { files, html: built.html, title };
  };

  try {
    yield { type: 'status', message: previous ? 'Editing the current design…' : 'Generating design…' };
    let { files, html, title } = yield* generateAndBuild(baseCtx);

    // Inner loop — clone of the `done` tool: render, return console errors, fix.
    yield { type: 'status', message: 'Rendering…' };
    let render = await renderer.render(html);
    for (let round = 0; render.consoleErrors.length > 0 && round < config.innerLoopMax; round++) {
      metrics.innerLoopRounds++;
      yield { type: 'status', message: `Fixing ${render.consoleErrors.length} console error(s)…` };
      ({ files, html, title } = yield* generateAndBuild({
        ...baseCtx,
        previousSource: files,
        consoleErrors: render.consoleErrors,
      }));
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
      ({ files, html, title } = yield* generateAndBuild({
        ...baseCtx,
        previousSource: files,
        critiqueIssues: critique.issues,
      }));
      render = await renderer.render(html);
      // Console regressions introduced by the fix get one cheap repair pass.
      if (render.consoleErrors.length > 0) {
        metrics.innerLoopRounds++;
        ({ files, html, title } = yield* generateAndBuild({
          ...baseCtx,
          previousSource: files,
          consoleErrors: render.consoleErrors,
        }));
        render = await renderer.render(html);
      }
    }

    // Screenshots were saved before the revision number existed; re-key them now.
    const revisionId = `rev-${String((await nextRevision(store, projectId))).padStart(4, '0')}`;
    await renameIterationScreenshots(store, projectId, revisionId, iterations);
    const artifact = await store.saveArtifact(projectId, { html, title, iterations, source: files });
    await store.saveScreenshot(projectId, `${artifact.id}-desktop.png`, render.screenshots.desktop);
    await store.saveScreenshot(projectId, `${artifact.id}-mobile.png`, render.screenshots.mobile);

    const lastCritique = iterations.at(-1)?.critique;
    const message = await store.appendMessage(projectId, {
      role: 'assistant',
      content: assistantSummary(title, iterations, lastCritique?.summary),
      artifactId: artifact.id,
    });

    metrics.artifactId = artifact.id;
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

async function nextRevision(store: ProjectStore, projectId: string): Promise<number> {
  return ((await store.getLatestArtifact(projectId))?.revision ?? 0) + 1;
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

// Re-exported for tests that need the render result type.
export type { RenderResult };
