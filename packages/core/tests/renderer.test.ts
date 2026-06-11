import { afterAll, describe, expect, it } from 'vitest';
import { Renderer } from '../src/pipeline/renderer.js';

/**
 * Real-Chromium contract tests for the QA loop's eyes.
 * Requires `pnpm exec playwright install chromium` (see docs/TESTING.md).
 */
describe('Renderer (real Chromium)', () => {
  const renderer = new Renderer();
  afterAll(() => renderer.close());

  const page = (body: string, extra = '') => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>t</title>${extra}</head>
<body>${body}</body></html>`;

  it('produces desktop and mobile PNG screenshots', async () => {
    const result = await renderer.render(page('<h1>Hello</h1>'), { axe: false });
    // PNG magic bytes.
    expect(result.screenshots.desktop.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(result.screenshots.mobile.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(result.consoleErrors).toEqual([]);
  });

  it('captures console and page errors (the `done` signal)', async () => {
    const result = await renderer.render(
      page('<p>boom</p>', '<script>console.error("explicit-error"); throw new Error("thrown-error");</script>'),
      { axe: false },
    );
    expect(result.consoleErrors.join('\n')).toContain('explicit-error');
    expect(result.consoleErrors.join('\n')).toContain('thrown-error');
  });

  it('prints a valid PDF (A4, backgrounds)', async () => {
    const pdf = await renderer.pdf(page('<h1 style="background:#1f5f4a;color:#fff">Poster</h1>'));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1024);
  });

  it('reports axe-core violations as deterministic findings', async () => {
    // Image without alt text → image-alt violation under wcag2a.
    const result = await renderer.render(
      page('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="50" height="50">'),
    );
    expect(result.axeViolations.join('\n')).toMatch(/image-alt/);
  });
});
