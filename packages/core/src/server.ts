import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import type { DesignSystem, GenerateRequest } from '@open-design/shared';
import type { CoreConfig } from './config.js';
import { buildHandoffZip, buildSourceZip, exportSlug } from './export.js';
import { applyTweakValues, mergeTweakValues } from './tweaks.js';
import type { LlmProvider } from './llm/types.js';
import type { RunLog } from './metrics.js';
import type { ArtifactBuilder } from './pipeline/builder.js';
import { runPipeline } from './pipeline/pipeline.js';
import type { ArtifactRenderer } from './pipeline/renderer.js';
import type { ProjectStore } from './storage.js';

export interface ServerDeps {
  config: CoreConfig;
  store: ProjectStore;
  provider: LlmProvider;
  builder: ArtifactBuilder;
  renderer: ArtifactRenderer;
  runLog?: RunLog;
}

export function createApp({ config, store, provider, builder, renderer, runLog }: ServerDeps) {
  const app = new Hono();
  app.use('/api/*', cors());

  app.get('/api/health', (c) =>
    c.json({ ok: true, provider: provider.name, models: provider.models, version: '0.1.0' }),
  );

  app.get('/api/projects', async (c) => c.json(await store.listProjects()));

  app.post('/api/projects', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Untitled project';
    const project = await store.createProject(name);
    // Reuse: copy another project's design system at creation.
    if (typeof body.copyDesignSystemFrom === 'string' && body.copyDesignSystemFrom) {
      const source = await store.getDesignSystem(body.copyDesignSystemFrom);
      if (source) {
        const { id, createdAt, ...draft } = source;
        await store.saveDesignSystem(project.id, draft);
        return c.json((await store.getProject(project.id))!, 201);
      }
    }
    return c.json(project, 201);
  });

  app.get('/api/projects/:id', async (c) => {
    const project = await store.getProject(c.req.param('id'));
    return project ? c.json(project) : c.json({ error: 'Not found' }, 404);
  });

  app.delete('/api/projects/:id', async (c) => {
    await store.deleteProject(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/api/projects/:id/messages', async (c) => c.json(await store.getMessages(c.req.param('id'))));

  app.get('/api/projects/:id/artifacts', async (c) => {
    const artifacts = await store.listArtifacts(c.req.param('id'));
    // List endpoint omits HTML/source bodies to stay light; fetch one artifact for those.
    return c.json(artifacts.map(({ html, source, ...meta }) => ({ ...meta, html: undefined, source: undefined })));
  });

  app.get('/api/projects/:id/artifacts/:artifactId', async (c) => {
    const artifact = await store.getArtifact(c.req.param('id'), c.req.param('artifactId'));
    return artifact ? c.json(artifact) : c.json({ error: 'Not found' }, 404);
  });

  /** "Make tweakable": parameterize a revision via CSS variables → new revision with a slider schema. */
  app.post('/api/projects/:id/artifacts/:artifactId/tweaks', async (c) => {
    const projectId = c.req.param('id');
    const artifact = await store.getArtifact(projectId, c.req.param('artifactId'));
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    const { files, tweaks } = await provider.makeTweakable(artifact.source);
    const built = await builder.build(files);
    if (!built.ok) {
      return c.json({ error: `Tweakable pass failed to build: ${built.errors.join('; ')}` }, 502);
    }
    const next = await store.saveArtifact(projectId, {
      html: built.html,
      title: `${artifact.title} (tweakable)`,
      iterations: [],
      source: files,
      tweaks,
    });
    return c.json(next, 201);
  });

  /** Persist slider values: deterministic CSS-variable rewrite → new revision. */
  app.post('/api/projects/:id/artifacts/:artifactId/tweaks/apply', async (c) => {
    const projectId = c.req.param('id');
    const artifact = await store.getArtifact(projectId, c.req.param('artifactId'));
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    if (!artifact.tweaks?.length) return c.json({ error: 'Artifact has no tweaks schema' }, 400);
    const body = await c.req.json().catch(() => ({}));
    if (!body.values || typeof body.values !== 'object') return c.json({ error: 'values is required' }, 400);
    const values = Object.fromEntries(
      Object.entries(body.values as Record<string, unknown>).filter(([, v]) => typeof v === 'string'),
    ) as Record<string, string>;

    const files = applyTweakValues(artifact.source, values);
    const built = await builder.build(files);
    if (!built.ok) return c.json({ error: `Tweaked source failed to build: ${built.errors.join('; ')}` }, 502);
    const next = await store.saveArtifact(projectId, {
      html: built.html,
      title: artifact.title,
      iterations: [],
      source: files,
      tweaks: mergeTweakValues(artifact.tweaks, values),
    });
    return c.json(next, 201);
  });

  app.get('/api/projects/:id/artifacts/:artifactId/export/html', async (c) => {
    const artifact = await store.getArtifact(c.req.param('id'), c.req.param('artifactId'));
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    return c.body(artifact.html, 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': `attachment; filename="${exportSlug(artifact)}.html"`,
    });
  });

  app.get('/api/projects/:id/artifacts/:artifactId/export/pdf', async (c) => {
    const artifact = await store.getArtifact(c.req.param('id'), c.req.param('artifactId'));
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    const pdf = await renderer.pdf(artifact.html);
    return c.body(new Uint8Array(pdf), 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${exportSlug(artifact)}.pdf"`,
    });
  });

  app.get('/api/projects/:id/artifacts/:artifactId/export/handoff', async (c) => {
    const projectId = c.req.param('id');
    const artifactId = c.req.param('artifactId');
    const artifact = await store.getArtifact(projectId, artifactId);
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    const zip = buildHandoffZip(artifact, await store.getDesignSystem(projectId), {
      desktop: await store.readScreenshot(projectId, `${artifactId}-desktop.png`),
      mobile: await store.readScreenshot(projectId, `${artifactId}-mobile.png`),
    });
    return c.body(new Uint8Array(zip), 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${exportSlug(artifact)}-handoff.zip"`,
    });
  });

  app.get('/api/projects/:id/artifacts/:artifactId/export/source', async (c) => {
    const artifact = await store.getArtifact(c.req.param('id'), c.req.param('artifactId'));
    if (!artifact) return c.json({ error: 'Not found' }, 404);
    const zip = buildSourceZip(artifact);
    return c.body(new Uint8Array(zip), 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${exportSlug(artifact)}-source.zip"`,
    });
  });

  app.get('/api/projects/:id/artifacts/:artifactId/screenshot', async (c) => {
    const variant = c.req.query('viewport') === 'mobile' ? 'mobile' : 'desktop';
    const png = await store.readScreenshot(c.req.param('id'), `${c.req.param('artifactId')}-${variant}.png`);
    if (!png) return c.json({ error: 'Not found' }, 404);
    return c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png' });
  });

  app.get('/api/projects/:id/design-system', async (c) => {
    const ds = await store.getDesignSystem(c.req.param('id'));
    return ds ? c.json(ds) : c.json(null);
  });

  app.post('/api/projects/:id/design-system/extract', async (c) => {
    const projectId = c.req.param('id');
    if (!(await store.getProject(projectId))) return c.json({ error: 'Not found' }, 404);
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.source !== 'string' || !body.source.trim()) {
      return c.json({ error: 'source (pasted CSS/tokens) is required' }, 400);
    }
    const { usage, ...draft } = await provider.extractDesignSystem(body.source);
    return c.json(await store.saveDesignSystem(projectId, draft));
  });

  app.put('/api/projects/:id/design-system', async (c) => {
    const body = (await c.req.json()) as Omit<DesignSystem, 'id' | 'createdAt'>;
    if (!body || typeof body.name !== 'string') return c.json({ error: 'name is required' }, 400);
    return c.json(await store.saveDesignSystem(c.req.param('id'), body));
  });

  app.post('/api/projects/:id/generate', async (c) => {
    const projectId = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as GenerateRequest;
    if (!body.prompt || typeof body.prompt !== 'string') return c.json({ error: 'prompt is required' }, 400);
    const project = await store.getProject(projectId);
    if (!project) return c.json({ error: 'Not found' }, 404);

    const target =
      body.target && typeof body.target.selector === 'string' && body.target.selector
        ? { selector: body.target.selector, text: typeof body.target.text === 'string' ? body.target.text : undefined }
        : undefined;
    const answers = Array.isArray(body.answers)
      ? body.answers
          .filter((a) => a && typeof a.question === 'string' && typeof a.answer === 'string')
          .map((a) => ({ question: a.question, answer: a.answer }))
      : undefined;

    return streamSSE(c, async (stream) => {
      const events = runPipeline(
        { config, provider, builder, renderer, store, runLog },
        projectId,
        { prompt: body.prompt, target, answers },
      );
      for await (const event of events) {
        await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      }
      await stream.close();
    });
  });

  return app;
}
