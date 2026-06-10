import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import path from 'node:path';
import { loadConfig, loadDotenv } from './config.js';
import { createProvider } from './llm/index.js';
import { RunLog } from './metrics.js';
import { ViteArtifactBuilder } from './pipeline/builder.js';
import { Renderer } from './pipeline/renderer.js';
import { createApp } from './server.js';
import { ProjectStore } from './storage.js';

loadDotenv();
const config = loadConfig();
const store = new ProjectStore(config.dataDir);
const provider = createProvider(config);
const builder = new ViteArtifactBuilder();
const renderer = new Renderer();
const runLog = new RunLog(config.dataDir);
const app = createApp({ config, store, provider, builder, renderer, runLog });

if (config.production) {
  // ADR-007: one process serves API + built SPA on a VPS.
  const root = path.relative(process.cwd(), config.webDistDir);
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ path: path.join(root, 'index.html') }));
}

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(
    `[open-design core] listening on http://localhost:${info.port} (provider: ${provider.name}, generator: ${provider.models.generator}, critic: ${provider.models.critic}${config.production ? ', serving SPA' : ''})`,
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void renderer.close().finally(() => {
      server.close();
      process.exit(0);
    });
  });
}
