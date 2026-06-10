import type { Artifact, GenerateEvent, IterationRecord } from '@open-design/shared';
import type { CoreConfig } from '../config.js';
import type { GenerationContext, LlmProvider } from '../llm/types.js';
import type { ProjectStore } from '../storage.js';
import type { ArtifactRenderer } from './renderer.js';

export interface PipelineDeps {
  config: Pick<CoreConfig, 'innerLoopMax' | 'verifierMaxIterations'>;
  provider: LlmProvider;
  renderer: ArtifactRenderer;
  store: ProjectStore;
}

/**
 * The Claude Design harness, reproduced (ADR-002):
 *   1. context assembly  2. generate  3. inner console-error loop (`done`)
 *   4. verifier loop (`fork_verifier_agent`): screenshot → axe → vision critique
 *   5. persist artifact + messages, emitting GenerateEvent at every step.
 */
export async function* runPipeline(
  deps: PipelineDeps,
  projectId: string,
  prompt: string,
): AsyncGenerator<GenerateEvent> {
  const { config, provider, renderer, store } = deps;

  const project = await store.getProject(projectId);
  if (!project) {
    yield { type: 'error', error: `Project ${projectId} not found` };
    return;
  }

  const userMessage = await store.appendMessage(projectId, { role: 'user', content: prompt });
  void userMessage;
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
    let { html, title } = await provider.generateHtml(baseCtx);
    yield { type: 'html', html, partial: false };

    // Inner loop — clone of the `done` tool: render, return console errors, fix.
    yield { type: 'status', message: 'Rendering…' };
    let render = await renderer.render(html);
    for (let round = 0; render.consoleErrors.length > 0 && round < config.innerLoopMax; round++) {
      yield { type: 'status', message: `Fixing ${render.consoleErrors.length} console error(s)…` };
      ({ html, title } = await provider.generateHtml({ ...baseCtx, previousHtml: html, consoleErrors: render.consoleErrors }));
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

      const screenshotName = `pending-iter-${iteration}-desktop.png`;
      const screenshotPath = await store.saveScreenshot(projectId, screenshotName, render.screenshots.desktop);
      const record: IterationRecord = {
        index: iteration,
        screenshotPath,
        critique,
        durationMs: Date.now() - started,
      };
      iterations.push(record);
      yield { type: 'iteration', iteration: record };
      yield { type: 'critique', critique };

      if (critique.accept) break;
      if (iteration === config.verifierMaxIterations - 1) break;

      yield { type: 'status', message: `Applying ${critique.issues.length} reviewer fix(es)…` };
      ({ html, title } = await provider.generateHtml({ ...baseCtx, previousHtml: html, critiqueIssues: critique.issues }));
      yield { type: 'html', html, partial: false };
      render = await renderer.render(html);
      // Console regressions introduced by the fix get one cheap repair pass.
      if (render.consoleErrors.length > 0) {
        ({ html, title } = await provider.generateHtml({ ...baseCtx, previousHtml: html, consoleErrors: render.consoleErrors }));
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
    yield { type: 'done', artifact, message };
  } catch (err) {
    yield { type: 'error', error: err instanceof Error ? err.message : String(err) };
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
