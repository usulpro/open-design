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
    expect(body).toContain('Writing code…');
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

  it('exports an artifact as PDF via the renderer', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Pdf' }) }),
    )) as Project;
    const generated = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A perfect poster' }),
    });
    await generated.text();

    const res = await app.request(`/api/projects/${project.id}/artifacts/rev-0001/export/pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toMatch(/filename=".+\.pdf"/);
    expect((await res.text()).startsWith('%PDF-')).toBe(true);

    expect((await app.request(`/api/projects/${project.id}/artifacts/rev-9999/export/pdf`)).status).toBe(404);
  });

  it('exports the React source as a complete zip project', async () => {
    const { unzipSync, strFromU8 } = await import('fflate');
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Zip' }) }),
    )) as Project;
    const generated = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A perfect gallery page' }),
    });
    await generated.text();

    const res = await app.request(`/api/projects/${project.id}/artifacts/rev-0001/export/source`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toMatch(/filename=".+-source\.zip"/);

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // PK magic
    const entries = unzipSync(bytes);
    const names = Object.keys(entries);
    expect(names).toEqual(
      expect.arrayContaining(['README.md', 'index.html', 'src/main.tsx', 'src/App.tsx', 'src/index.css']),
    );
    const readme = strFromU8(entries['README.md']);
    expect(readme).toContain('npm create vite@latest');
    expect(readme).toContain('@tailwindcss/vite');
    expect(strFromU8(entries['src/index.css'])).toContain('@import "tailwindcss";');

    expect((await app.request(`/api/projects/${project.id}/artifacts/rev-9999/export/source`)).status).toBe(404);
  });

  it('make-tweakable creates a parameterized revision with a slider schema', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Tweaks' }) }),
    )) as Project;
    const generated = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A perfect tweakable page' }),
    });
    await generated.text();

    const res = await app.request(`/api/projects/${project.id}/artifacts/rev-0001/tweaks`, { method: 'POST' });
    expect(res.status).toBe(201);
    const artifact = (await json(res)) as Artifact;
    expect(artifact.id).toBe('rev-0002');
    expect(artifact.tweaks).toHaveLength(2);
    expect(artifact.tweaks![0]).toMatchObject({ name: '--tweak-accent', type: 'color' });
    expect(artifact.tweaks![1]).toMatchObject({ name: '--tweak-section-gap', type: 'range', unit: 'rem' });
    // Source got parameterized: variables referenced and defined.
    expect(artifact.source['src/App.tsx']).toContain('var(--tweak-accent)');
    expect(artifact.source['src/index.css']).toContain('--tweak-accent:');

    expect((await app.request(`/api/projects/${project.id}/artifacts/rev-9999/tweaks`, { method: 'POST' })).status).toBe(404);
  });

  it('extracts a design system from pasted CSS with exact values', async () => {
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Extract' }) }),
    )) as Project;

    const css = `/* Acme brand */
:root { --brand: #0a2540; --paper: #faf9f5; }
h1 { font-family: "Fraunces", serif; color: #0a2540; }
body { font-family: 'Source Serif 4', Georgia, serif; background: #faf9f5; }`;

    const res = await app.request(`/api/projects/${project.id}/design-system/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: css }),
    });
    expect(res.status).toBe(200);
    const ds = await json(res);
    expect(ds.colors.accent).toBe('#0a2540');
    expect(Object.values(ds.colors)).toContain('#faf9f5');
    expect(ds.typography).toEqual({ heading: 'Fraunces', body: 'Source Serif 4' });

    // Persisted — the next generation will use it.
    expect(await json(await app.request(`/api/projects/${project.id}/design-system`))).toMatchObject({
      colors: { accent: '#0a2540' },
    });

    const noSource = await app.request(`/api/projects/${project.id}/design-system/extract`, { method: 'POST', body: '{}' });
    expect(noSource.status).toBe(400);
  });

  it('copies a design system from another project at creation', async () => {
    const source = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Source' }) }),
    )) as Project;
    await app.request(`/api/projects/${source.id}/design-system`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Brandbook',
        colors: { accent: '#123456' },
        typography: { heading: 'Jost', body: 'Georgia' },
        rules: 'reuse me',
      }),
    });
    // Source project is now flagged as a copy source.
    expect(((await json(await app.request(`/api/projects/${source.id}`))) as Project).designSystemId).toBeTruthy();

    const copy = (await json(
      await app.request('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Copy', copyDesignSystemFrom: source.id }),
      }),
    )) as Project;
    expect(copy.designSystemId).toBeTruthy();
    expect(await json(await app.request(`/api/projects/${copy.id}/design-system`))).toMatchObject({
      name: 'Brandbook',
      colors: { accent: '#123456' },
    });
  });

  it('exports a handoff bundle with source, manifest, screenshots and HANDOFF.md', async () => {
    const { unzipSync, strFromU8 } = await import('fflate');
    const project = (await json(
      await app.request('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Handoff' }) }),
    )) as Project;
    await app.request(`/api/projects/${project.id}/design-system`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'HandBrand',
        colors: { accent: '#445566' },
        typography: { heading: 'Jost', body: 'Georgia' },
        rules: '',
      }),
    });
    const generated = await app.request(`/api/projects/${project.id}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A perfect handoff page' }),
    });
    await generated.text();

    const res = await app.request(`/api/projects/${project.id}/artifacts/rev-0001/export/handoff`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/-handoff\.zip"/);

    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(entries);
    expect(names).toEqual(
      expect.arrayContaining([
        'HANDOFF.md',
        'README.md',
        'index.html',
        'src/App.tsx',
        'design-system.json',
        'screenshots/desktop.png',
        'screenshots/mobile.png',
      ]),
    );
    const handoff = strFromU8(entries['HANDOFF.md']);
    expect(handoff).toContain('HandBrand');
    expect(handoff).toContain('visual contract');
    expect(JSON.parse(strFromU8(entries['design-system.json']))).toMatchObject({ colors: { accent: '#445566' } });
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
