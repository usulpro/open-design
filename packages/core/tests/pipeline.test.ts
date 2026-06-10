import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GenerateEvent } from '@open-design/shared';
import { MockProvider } from '../src/llm/mock.js';
import { RunLog } from '../src/metrics.js';
import { runPipeline } from '../src/pipeline/pipeline.js';
import type { ProjectStore } from '../src/storage.js';
import { FakeRenderer, tempStore } from './helpers.js';

async function collect(events: AsyncGenerator<GenerateEvent>): Promise<GenerateEvent[]> {
  const all: GenerateEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

describe('runPipeline (mock provider + fake renderer)', () => {
  let store: ProjectStore;
  let cleanup: () => Promise<void>;
  let renderer: FakeRenderer;
  const config = { innerLoopMax: 2, verifierMaxIterations: 3 };

  beforeEach(async () => {
    ({ store, cleanup } = await tempStore());
    renderer = new FakeRenderer();
  });
  afterEach(() => cleanup());

  it('runs the full loop: generate → verify (reject) → fix → verify (accept)', async () => {
    const project = await store.createProject('Loop');
    const events = await collect(
      runPipeline({ config, provider: new MockProvider(), renderer, store }, project.id, 'A landing page for a bakery'),
    );

    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(2);
    expect(critiques[0]).toMatchObject({ critique: { accept: false } });
    expect(critiques[1]).toMatchObject({ critique: { accept: true, score: 9 } });

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(done.artifact.html).toContain('data-verified');
    expect(done.artifact.iterations).toHaveLength(2);
    expect(done.artifact.iterations[0].screenshotPath).toMatch(/^screenshots\/rev-0001-iter-0-desktop\.png$/);
    expect(done.message.role).toBe('assistant');
    expect(done.message.artifactId).toBe('rev-0001');

    // Persisted state matches the streamed result.
    expect(await store.getLatestArtifact(project.id)).toMatchObject({ id: 'rev-0001' });
    expect(await store.readScreenshot(project.id, 'rev-0001-desktop.png')).not.toBeNull();
    const messages = await store.getMessages(project.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('exercises the inner console-error loop (clone of `done`)', async () => {
    const project = await store.createProject('Inner loop');
    const events = await collect(
      runPipeline({ config, provider: new MockProvider(), renderer, store }, project.id, 'a broken widget'),
    );

    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.message : ''));
    expect(statuses.some((s) => s.includes('console error'))).toBe(true);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(done.artifact.html).not.toContain('mock-intentional-error');
  });

  it('accepts immediately for a "perfect" brief — silent verifier passes on first try', async () => {
    const project = await store.createProject('Perfect');
    const events = await collect(
      runPipeline({ config, provider: new MockProvider(), renderer, store }, project.id, 'a perfect pricing page'),
    );

    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(1);
    expect(critiques[0]).toMatchObject({ critique: { accept: true } });
    // 1 initial render, no fix rounds, no extra verifier renders.
    expect(renderer.renderCount).toBe(1);
  });

  it('stops at the verifier iteration cap instead of looping forever', async () => {
    const project = await store.createProject('Cap');
    const provider = new MockProvider();
    // Force permanent rejection: strip the marker the mock critic looks for.
    const original = provider.generateHtml.bind(provider);
    provider.generateHtml = async (ctx, onChunk) => {
      const result = await original(ctx, onChunk);
      return { ...result, html: result.html.replace(' data-verified="true"', '') };
    };

    const events = await collect(runPipeline({ config, provider, renderer, store }, project.id, 'anything'));
    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(config.verifierMaxIterations);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('appends a run record with full metrics to runs.jsonl', async () => {
    const { store: s, dir, cleanup: c } = await tempStore();
    try {
      const runLog = new RunLog(dir);
      const project = await s.createProject('Telemetry');
      await collect(
        runPipeline({ config, provider: new MockProvider(), renderer, store: s, runLog }, project.id, 'a broken widget'),
      );

      const records = await runLog.readAll();
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        projectId: project.id,
        artifactId: 'rev-0001',
        brief: 'a broken widget',
        provider: 'mock',
        generatorModel: 'mock',
        criticModel: 'mock',
        innerLoopRounds: 1,
        verifierIterations: 2,
        scores: [6, 9],
        accepted: true,
        error: null,
      });
      expect(records[0].generationCalls).toBe(3); // initial + console fix + critique fix
      expect(records[0].critiqueCalls).toBe(2);
      expect(records[0].durationMs).toBeGreaterThanOrEqual(0);
      expect(records[0].htmlBytes).toBeGreaterThan(0);
    } finally {
      await c();
    }
  });

  it('emits an error event for an unknown project', async () => {
    const events = await collect(
      runPipeline({ config, provider: new MockProvider(), renderer, store }, 'missing12345', 'x'),
    );
    expect(events).toEqual([{ type: 'error', error: expect.stringContaining('not found') }]);
  });
});
