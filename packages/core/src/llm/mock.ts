import type { CritiqueInput, CritiqueResult, GenerationContext, GenerationResult, LlmProvider } from './types.js';

/**
 * Deterministic, key-free provider (ADR-003). Powers tests and key-less local dev.
 *
 * Stateless behavior, driven purely by inputs:
 * - brief contains "broken"  → first pass returns HTML with a throwing script,
 *   exercising the inner console-error loop; the fix pass returns clean HTML.
 * - critique rejects HTML without the `data-verified` marker and accepts HTML with it;
 *   the fix pass (critiqueIssues present) adds the marker — exercising one full
 *   verifier iteration. Briefs containing "perfect" are accepted immediately
 *   because the first generation already carries the marker.
 *
 * Templates reference no network resources, so rendering works offline.
 */
export class MockProvider implements LlmProvider {
  readonly name = 'mock';
  readonly models = { generator: 'mock', critic: 'mock' };

  async generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult> {
    const fixingErrors = Boolean(ctx.consoleErrors?.length);
    const fixingCritique = Boolean(ctx.critiqueIssues?.length);
    // Broken only on the very first pass — any fix round returns clean HTML.
    const wantBroken = /broken/i.test(ctx.brief) && !fixingErrors && !fixingCritique;
    const verified = /perfect/i.test(ctx.brief) || fixingCritique;

    const html = template({
      brief: ctx.brief,
      broken: wantBroken,
      verified,
      accent: ctx.designSystem?.colors?.accent ?? '#1f5f4a',
    });
    const title = `Mock design: ${ctx.brief.slice(0, 40)}`;
    if (onChunk) {
      // Simulate streaming in a few chunks.
      const step = Math.ceil(html.length / 4);
      for (let i = 0; i < html.length; i += step) onChunk(html.slice(i, i + step));
    }
    return { html, title };
  }

  async critique(input: CritiqueInput): Promise<CritiqueResult> {
    const accepted = input.html.includes('data-verified');
    return accepted
      ? { score: 9, accept: true, issues: [], summary: 'Mock verifier: accepted.' }
      : {
          score: 6,
          accept: false,
          issues: ['Increase the hero heading size to improve hierarchy', 'Add visible focus styles to the primary button'],
          summary: 'Mock verifier: first pass rejected to exercise the iteration loop.',
        };
  }
}

function template(opts: { brief: string; broken: boolean; verified: boolean; accent: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Mock design</title>
<style>
  :root { --accent: ${opts.accent}; }
  body { margin: 0; font-family: Georgia, 'Times New Roman', serif; color: #1a1a18; background: #f7f6f2; }
  header { padding: 4rem 2rem; border-bottom: 3px solid var(--accent); }
  h1 { font-size: ${opts.verified ? '4rem' : '2.5rem'}; margin: 0 0 0.5rem; letter-spacing: -0.02em; text-wrap: pretty; }
  p.lede { font-size: 1.25rem; max-width: 42ch; }
  main { display: grid; gap: 1.5rem; padding: 2rem; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); }
  .card { background: #fff; border: 1px solid #ddd8cc; padding: 1.5rem; }
  button.primary { background: var(--accent); color: #fff; border: 0; padding: 0.75rem 1.5rem; font-size: 1rem; cursor: pointer; }
  ${opts.verified ? 'button.primary:focus-visible { outline: 3px solid #1a1a18; outline-offset: 2px; }' : ''}
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
</style>
</head>
<body${opts.verified ? ' data-verified="true"' : ''}>
<header>
  <h1>Open Design mock artifact</h1>
  <p class="lede">Deterministic preview generated for: ${escapeHtml(opts.brief)}</p>
</header>
<main>
  <section class="card"><h2>Section one</h2><p>Static placeholder content used by the test loop.</p></section>
  <section class="card"><h2>Section two</h2><button class="primary" type="button">Save changes</button></section>
</main>
${opts.broken ? '<script>throw new Error("mock-intentional-error");</script>' : ''}
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
