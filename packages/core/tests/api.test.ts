import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import type { Artifact, Project } from '@open-design/shared';
import { MockProvider } from '../src/llm/mock.js';
import { createApp } from '../src/server.js';
import type { ProjectStore } from '../src/storage.js';
import { FakeBuilder, FakeRenderer, tempStore } from './helpers.js';

describe('HTTP API', () => {
  let app: Hono;
  let store: ProjectStore;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ store, cleanup } = await tempStore());
    app = createApp({
      config: {
        port: 0,
        dataDir: '',
        llmProvider: 'mock',
        openrouterBaseUrl: 'https://openrouter.ai/api/v1',
        generatorModel: 'mock',
        criticModel: 'mock',
        innerLoopMax: 2,
        verifierMaxIterations: 3,
        production: false,
        webDistDir: '',
      },
      store,
      provider: new MockProvider(),
      builder: new FakeBuilder(),
      renderer: new FakeRenderer(),
    });
  });
  afterEach(() => cleanup());

  const json = (res: Response) => res.json() as Promise<any>;

  it('reports health with provider info', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ ok: true, provider: 'mock' });
  });

  it('creates, lists and deletes projects', async () => {
    const created = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'My landing' }),
    });
    expect(created.status).toBe(201);
    const project = (await json(created)) as Project;

    const list = (await json(await app.request('/api/projects'))) as Project[];
    expect(list.map((p) => p.id)).toContain(project.id);

    expect((await app.request(`/api/projects/${project.id}`)).status).toBe(200);
    await app.request(`/api/projects/${project.id}`, { method: 'DELETE' });
    expect((await app.request(`/api/projects/${project.id}`)).status).toBe(404);
  });

  it('validates generate requests', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'x' }) }),
    )) as Project;

    const noPrompt = await app.request(`/api/projects/${project.id}/generate`, { method: 'POST', body: '{}' });
    expect(noPrompt.status).toBe(400);

    const missing = await app.request('/api/projects/nope00000000/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt: 'hi' }),
    });
    expect(missing.status).toBe(404);
  });

  it('streams the generation pipeline as SSE and persists results', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'SSE' }) }),
    )) as Project;

    const res = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A pricing page' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const body = await res.text();
    expect(body).toContain('event: status');
    expect(body).toContain('event: critique');
    expect(body).toContain('event: done');

    const artifacts = (await json(await app.request(`/api/projects/${project.id}/artifacts`))) as Artifact[];
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0].html).toBeUndefined();

    const artifact = (await json(
      await app.request(`/api/projects/${project.id}/artifacts/${artifacts[0].id}`),
    )) as Artifact;
    expect(artifact.html).toContain('<!DOCTYPE html>');

    const screenshot = await app.request(`/api/projects/${project.id}/artifacts/${artifacts[0].id}/screenshot`);
    expect(screenshot.status).toBe(200);
    expect(screenshot.headers.get('content-type')).toBe('image/png');
  });

  it('exports an artifact as a downloadable standalone HTML file', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Export' }) }),
    )) as Project;
    const generated = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A perfect hero section' }),
    });
    await generated.text(); // drain the SSE stream so the artifact is persisted


    const res = await app.request(`/api/projects/${project.id}/artifacts/rev-0001/export/html`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename=".+\.html"$/);
    // The download IS the artifact bundle — self-contained by ADR-001.
    const body = await res.text();
    const artifact = (await json(await app.request(`/api/projects/${project.id}/artifacts/rev-0001`))) as Artifact;
    expect(body).toBe(artifact.html);

    const missing = await app.request(`/api/projects/${project.id}/artifacts/rev-9999/export/html`);
    expect(missing.status).toBe(404);
  });

  it('round-trips the design system', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'DS' }) }),
    )) as Project;

    expect(await json(await app.request(`/api/projects/${project.id}/design-system`))).toBeNull();

    const put = await app.request(`/api/projects/${project.id}/design-system`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Acme',
        colors: { accent: '#0a2540' },
        typography: { heading: 'Fraunces', body: 'Source Serif 4' },
        rules: 'No gradients.',
      }),
    });
    expect(put.status).toBe(200);
    expect(await json(await app.request(`/api/projects/${project.id}/design-system`))).toMatchObject({
      name: 'Acme',
      colors: { accent: '#0a2540' },
    });
  });
});
