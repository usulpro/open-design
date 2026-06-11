import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ArtifactBuilder, BuildOutcome, SourceFiles } from '../src/pipeline/builder.js';
import type { ArtifactRenderer, RenderResult } from '../src/pipeline/renderer.js';
import { ProjectStore } from '../src/storage.js';

export async function tempStore(): Promise<{ store: ProjectStore; dir: string; cleanup: () => Promise<void> }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'open-design-test-'));
  return {
    store: new ProjectStore(dir),
    dir,
    cleanup: () => fs.rm(dir, { recursive: true, force: true }),
  };
}

/**
 * Drop-in Renderer replacement for fast pipeline/API tests (no Chromium).
 * Reports a console error when the HTML contains the mock provider's
 * intentional thrower, mirroring what real Chromium would surface.
 */
export class FakeRenderer implements ArtifactRenderer {
  renderCount = 0;

  async render(html: string): Promise<RenderResult> {
    this.renderCount++;
    return {
      consoleErrors: html.includes('mock-intentional-error') ? ['Error: mock-intentional-error'] : [],
      screenshots: { desktop: Buffer.from('fake-png-desktop'), mobile: Buffer.from('fake-png-mobile') },
      axeViolations: [],
    };
  }

  async pdf(): Promise<Buffer> {
    return Buffer.from('%PDF-1.4 fake');
  }

  async close(): Promise<void> {}
}

/**
 * Drop-in builder replacement for fast pipeline/API tests (no Vite).
 * "Builds" by concatenating sources into a pseudo-HTML document, so content
 * markers (data-verified, mock-intentional-error) flow through to FakeRenderer
 * and the mock critic exactly like a real bundle would carry them. Mirrors the
 * mock provider's contract: a source containing `const oops = (;` fails the
 * build until a fix pass removes it.
 */
export class FakeBuilder implements ArtifactBuilder {
  buildCount = 0;

  async build(files: SourceFiles): Promise<BuildOutcome> {
    this.buildCount++;
    const all = Object.values(files).join('\n');
    if (all.includes('const oops = (;')) {
      return { ok: false, errors: ['Unexpected token (App.tsx:8:18)'] };
    }
    return { ok: true, html: `<!DOCTYPE html><html><body><script>/*\n${all}\n*/</script></body></html>` };
  }
}
