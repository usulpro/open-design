import { chromium, type Browser } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

export interface RenderResult {
  consoleErrors: string[];
  screenshots: { desktop: Buffer; mobile: Buffer };
  axeViolations: string[];
}

/** What the pipeline needs from a renderer; lets tests substitute a fake. */
export interface ArtifactRenderer {
  render(html: string, opts?: { axe?: boolean }): Promise<RenderResult>;
  /** Print the artifact to PDF (export surface, ADR-009). */
  pdf(html: string): Promise<Buffer>;
  close(): Promise<void>;
}

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };

/**
 * Headless renderer for the QA loops (ADR-002/004): loads artifact HTML in
 * Chromium, captures console/page errors, full-page screenshots at desktop and
 * mobile viewports, and axe-core findings. One browser instance, reused.
 */
export class Renderer implements ArtifactRenderer {
  private browser: Browser | null = null;

  private async getBrowser(): Promise<Browser> {
    if (!this.browser || !this.browser.isConnected()) {
      this.browser = await chromium.launch();
    }
    return this.browser;
  }

  async render(html: string, opts: { axe?: boolean } = {}): Promise<RenderResult> {
    const browser = await this.getBrowser();
    const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(String(err)));

      await page.setContent(html, { waitUntil: 'load', timeout: 15000 });
      // Give CDN runtimes (Tailwind browser build, esm.sh) a beat to settle.
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

      const desktop = await page.screenshot({ fullPage: true });

      let axeViolations: string[] = [];
      if (opts.axe !== false) {
        try {
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa'])
            .analyze();
          axeViolations = results.violations.map(
            (v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.help} — ${v.nodes.length} node(s)`,
          );
        } catch {
          // axe failing must not break the pipeline; vision critique still runs.
        }
      }

      await page.setViewportSize(MOBILE);
      const mobile = await page.screenshot({ fullPage: true });

      return { consoleErrors, screenshots: { desktop, mobile }, axeViolations };
    } finally {
      await context.close();
    }
  }

  async pdf(html: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load', timeout: 15000 });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      return await page.pdf({ format: 'A4', printBackground: true });
    } finally {
      await context.close();
    }
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
  }
}
