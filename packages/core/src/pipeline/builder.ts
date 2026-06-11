import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { build, type InlineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Artifact source files keyed by path relative to the build root (e.g. "src/App.tsx"). */
export type SourceFiles = Record<string, string>;

export type BuildOutcome = { ok: true; html: string } | { ok: false; errors: string[] };

/** What the pipeline needs from a builder; lets tests substitute a fake. */
export interface ArtifactBuilder {
  build(files: SourceFiles): Promise<BuildOutcome>;
}

/** Template files the builder owns; generated source cannot override them.
 *  Also exported for the source-zip export, so an exported project is complete. */
export const ARTIFACT_TEMPLATE: SourceFiles = {
  'index.html': `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Artifact</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  'src/main.tsx': `import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
`,
};

const TAILWIND_IMPORT = '@import "tailwindcss";';

/**
 * The React artifact compiler (ADR-001 v2): takes model-written React/TSX
 * source, builds it with Vite (+ Tailwind v4, + singlefile inlining) and
 * returns ONE self-contained HTML document — so everything downstream
 * (srcdoc preview, screenshots, HTML/PDF export) stays single-file.
 *
 * Build dirs live under packages/core/.artifact-builds/ so bare imports
 * (react, react-dom) resolve against core's node_modules by normal Node
 * directory walking. Each build gets a unique dir — parallel-safe.
 */
export class ViteArtifactBuilder implements ArtifactBuilder {
  private buildsRoot = path.join(import.meta.dirname, '../../.artifact-builds');

  async build(files: SourceFiles): Promise<BuildOutcome> {
    const dir = path.join(this.buildsRoot, nanoid(8));
    try {
      await this.writeSources(dir, files);
      const config: InlineConfig = {
        root: dir,
        configFile: false,
        envFile: false,
        logLevel: 'silent',
        plugins: [react(), tailwindcss(), viteSingleFile()],
        build: { outDir: 'dist', emptyOutDir: true, minify: false },
      };
      await build(config);
      const html = await fs.readFile(path.join(dir, 'dist/index.html'), 'utf8');
      return { ok: true, html };
    } catch (err) {
      return { ok: false, errors: [formatBuildError(err)] };
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async writeSources(dir: string, files: SourceFiles): Promise<void> {
    const sanitized: SourceFiles = {};
    for (const [rel, content] of Object.entries(files)) {
      const normalized = path.posix.normalize(rel).replace(/^\/+/, '');
      if (normalized.startsWith('..') || path.isAbsolute(normalized)) {
        throw new Error(`Illegal artifact source path: ${rel}`);
      }
      if (!normalized.startsWith('src/')) {
        throw new Error(`Artifact sources must live under src/ (got: ${rel})`);
      }
      sanitized[normalized] = content;
    }
    if (!sanitized['src/App.tsx']) {
      throw new Error('Artifact source must include src/App.tsx with a default-exported App component');
    }
    // index.css belongs to the model (custom styles) but must keep Tailwind wired
    // up, and @import rules must precede all other rules (models routinely put
    // Google Fonts imports mid-file) — hoist them, Tailwind first.
    sanitized['src/index.css'] = normalizeIndexCss(sanitized['src/index.css']);

    for (const [rel, content] of Object.entries({ ...sanitized, ...ARTIFACT_TEMPLATE })) {
      const file = path.join(dir, rel);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, 'utf8');
    }
  }
}

/** Hoist @import rules to the top (CSS requirement), with Tailwind's first. */
export function normalizeIndexCss(css: string | undefined): string {
  // Quoted segments may contain semicolons (Google Fonts: wght@0,400;0,700),
  // so the spec part must be matched wholesale, not up to the first ';'.
  const importRe = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)"']*)\s*\)|"[^"]*"|'[^']*')[^;{]*;/g;
  const imports: string[] = [];
  const body = (css ?? '').replace(importRe, (match) => {
    imports.push(match);
    return '';
  });
  const others = imports.filter((i) => !i.includes('"tailwindcss"') && !i.includes("'tailwindcss'"));
  return `${[TAILWIND_IMPORT, ...others].join('\n')}\n${body.trimStart()}`;
}

function formatBuildError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { message?: string; loc?: { file?: string; line?: number; column?: number }; frame?: string };
    const loc = e.loc?.file ? ` (${path.basename(e.loc.file)}:${e.loc.line}:${e.loc.column})` : '';
    const frame = e.frame ? `\n${e.frame}` : '';
    return `${e.message ?? String(err)}${loc}${frame}`;
  }
  return String(err);
}
