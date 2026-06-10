import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

  async close(): Promise<void> {}
}
