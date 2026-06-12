import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GenerateEvent } from '@open-design/shared';
import { MockProvider } from '../src/llm/mock.js';
import { RunLog } from '../src/metrics.js';
import { runPipeline, type PipelineDeps } from '../src/pipeline/pipeline.js';
import type { ProjectStore } from '../src/storage.js';
import { FakeBuilder, FakeRenderer, tempStore } from './helpers.js';

async function collect(events: AsyncGenerator<GenerateEvent>): Promise<GenerateEvent[]> {
  const all: GenerateEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

describe('runPipeline (mock provider + fake builder/renderer)', () => {
  let store: ProjectStore;
  let cleanup: () => Promise<void>;
  let renderer: FakeRenderer;
  let builder: FakeBuilder;
  const config = { innerLoopMax: 2, verifierMaxIterations: 3 };
  const deps = (overrides: Partial<PipelineDeps> = {}): PipelineDeps => ({
    config,
    provider: new MockProvider(),
    builder,
    renderer,
    store,
    ...overrides,
  });

  beforeEach(async () => {
    ({ store, cleanup } = await tempStore());
    renderer = new FakeRenderer();
    builder = new FakeBuilder();
  });
  afterEach(() => cleanup());

  it('runs the full loop: generate → build → verify (reject) → fix → verify (accept)', async () => {
    const project = await store.createProject('Loop');
    const events = await collect(runPipeline(deps(), project.id, 'A landing page for a bakery'));

    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(2);
    expect(critiques[0]).toMatchObject({ critique: { accept: false } });
    expect(critiques[1]).toMatchObject({ critique: { accept: true, score: 9 } });

    // Live generation progress reached the stream (mock emits one chunk).
    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.message : ''));
    expect(statuses.some((s) => /Writing code… done/.test(s))).toBe(true);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(done.artifact.html).toContain('data-verified');
    expect(done.artifact.source['src/App.tsx']).toContain('export default function App');
    expect(done.artifact.source['src/components/Card.tsx']).toBeDefined();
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

  it('exercises the build-fix loop on non-compiling source', async () => {
    const project = await store.createProject('Build loop');
    const events = await collect(runPipeline(deps(), project.id, 'an unbuildable widget'));

    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.message : ''));
    expect(statuses.some((s) => s.includes('build error'))).toBe(true);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(done.artifact.source['src/App.tsx']).not.toContain('const oops = (;');
  });

  it('exercises the inner console-error loop (clone of `done`)', async () => {
    const project = await store.createProject('Inner loop');
    const events = await collect(runPipeline(deps(), project.id, 'a broken widget'));

    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.type === 'status' ? e.message : ''));
    expect(statuses.some((s) => s.includes('console error'))).toBe(true);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(done.artifact.html).not.toContain('mock-intentional-error');
  });

  it('accepts immediately for a "perfect" brief — silent verifier passes on first try', async () => {
    const project = await store.createProject('Perfect');
    const events = await collect(runPipeline(deps(), project.id, 'a perfect pricing page'));

    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(1);
    expect(critiques[0]).toMatchObject({ critique: { accept: true } });
    // 1 build + 1 render, no fix rounds, no extra verifier passes.
    expect(builder.buildCount).toBe(1);
    expect(renderer.renderCount).toBe(1);
  });

  it('stops at the verifier iteration cap instead of looping forever', async () => {
    const project = await store.createProject('Cap');
    const provider = new MockProvider();
    // Force permanent rejection: strip the marker the mock critic looks for.
    const original = provider.generateHtml.bind(provider);
    provider.generateHtml = async (ctx, onChunk) => {
      const result = await original(ctx, onChunk);
      const files = { ...result.files };
      files['src/App.tsx'] = files['src/App.tsx'].replace(' data-verified="true"', '');
      return { ...result, files };
    };

    const events = await collect(runPipeline(deps({ provider }), project.id, 'anything'));
    const critiques = events.filter((e) => e.type === 'critique');
    expect(critiques).toHaveLength(config.verifierMaxIterations);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('applies an element-targeted comment as a minimal edit (inline comments)', async () => {
    const project = await store.createProject('Comments');
    await collect(runPipeline(deps(), project.id, 'A perfect base page'));
    const before = await store.getLatestArtifact(project.id);

    const events = await collect(
      runPipeline(deps(), project.id, {
        prompt: 'set text to Checkout',
        target: {
          selector: '#root > main > section > section:nth-of-type(2) button',
          text: 'Save changes',
        },
      }),
    );
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;

    // The button changed; the rest of the source is untouched (minimal diff).
    expect(done.artifact.source['src/App.tsx']).toContain("'Checkout'");
    expect(done.artifact.source['src/App.tsx']).not.toContain("{saved ? 'Saved' : 'Save changes'}");
    expect(done.artifact.source['src/components/Card.tsx']).toBe(before!.source['src/components/Card.tsx']);
    // Verified marker survived the edit → silent verifier accepts on pass 1.
    expect(done.artifact.iterations).toHaveLength(1);
    expect(done.artifact.iterations[0].critique?.accept).toBe(true);

    // The stored user message carries the scoped instruction (transparent history).
    const messages = await store.getMessages(project.id);
    expect(messages.at(-2)?.content).toContain('Change ONLY the element matching CSS selector');
  });

  it('appends a run record with full metrics to runs.jsonl', async () => {
    const { store: s, dir, cleanup: c } = await tempStore();
    try {
      const runLog = new RunLog(dir);
      const project = await s.createProject('Telemetry');
      await collect(runPipeline(deps({ store: s, runLog }), project.id, 'a broken widget'));

      const records = await runLog.readAll();
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        projectId: project.id,
        artifactId: 'rev-0001',
        brief: 'a broken widget',
        provider: 'mock',
        generatorModel: 'mock',
        criticModel: 'mock',
        buildFixRounds: 0,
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

  it('errors out when the build never succeeds', async () => {
    const project = await store.createProject('Hopeless build');
    const provider = new MockProvider();
    const original = provider.generateHtml.bind(provider);
    provider.generateHtml = async (ctx, onChunk) => {
      const result = await original(ctx, onChunk);
      const files = { ...result.files, 'src/App.tsx': result.files['src/App.tsx'] + '\nconst oops = (;\n' };
      return { ...result, files };
    };

    const events = await collect(runPipeline(deps({ provider }), project.id, 'anything'));
    expect(events.at(-1)).toMatchObject({ type: 'error', error: expect.stringContaining('failed to build') });
  });

  it('asks a clarifying quiz for vague first briefs, then designs with answers', async () => {
    const project = await store.createProject('Quiz');

    const quizEvents = await collect(runPipeline(deps(), project.id, 'a vague landing page'));
    expect(quizEvents).toEqual([
      { type: 'quiz', questions: ['Who is the primary audience?', 'Light and airy, or dark and bold?'] },
    ]);
    // The quiz is part of the chat history; no artifact yet.
    expect((await store.getMessages(project.id)).at(-1)?.content).toContain('Who is the primary audience?');
    expect(await store.getLatestArtifact(project.id)).toBeNull();

    const events = await collect(
      runPipeline(deps(), project.id, {
        prompt: 'a vague landing page',
        answers: [
          { question: 'Who is the primary audience?', answer: 'Indie bakers' },
          { question: 'Light and airy, or dark and bold?', answer: 'Light' },
        ],
      }),
    );
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    // The enriched brief reached the generator and the stored history.
    const messages = await store.getMessages(project.id);
    expect(messages.at(-2)?.content).toContain('Clarifications from the user');
    expect(messages.at(-2)?.content).toContain('Indie bakers');
  });

  it('skipQuiz suppresses the quiz even for vague first briefs (eval mode)', async () => {
    const project = await store.createProject('Skip quiz');
    const events = await collect(runPipeline(deps(), project.id, { prompt: 'a vague perfect page', skipQuiz: true }));
    expect(events.some((e) => e.type === 'quiz')).toBe(false);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('never quizzes on follow-up generations', async () => {
    const project = await store.createProject('No re-quiz');
    await collect(runPipeline(deps(), project.id, 'a perfect first page'));
    const events = await collect(runPipeline(deps(), project.id, 'now make it vague and moody'));
    expect(events.some((e) => e.type === 'quiz')).toBe(false);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('survives an instantly-rejecting provider with an error event (no unhandledRejection)', async () => {
    const project = await store.createProject('Reject');
    const provider = new MockProvider();
    provider.generateHtml = async () => {
      throw new Error('upstream exploded');
    };
    const events = await collect(runPipeline(deps({ provider }), project.id, 'a perfect page'));
    expect(events.at(-1)).toMatchObject({ type: 'error', error: expect.stringContaining('upstream exploded') });
  });

  it('emits an error event for an unknown project', async () => {
    const events = await collect(runPipeline(deps(), 'missing12345', 'x'));
    expect(events).toEqual([{ type: 'error', error: expect.stringContaining('not found') }]);
  });
});
