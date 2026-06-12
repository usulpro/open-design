import type {
  CritiqueInput,
  CritiqueResult,
  ExtractionResult,
  GenerationContext,
  GenerationResult,
  LlmProvider,
  TweakableResult,
} from './types.js';

/**
 * Deterministic, key-free provider (ADR-003). Powers tests and key-less local dev.
 *
 * Stateless behavior, driven purely by inputs:
 * - brief contains "unbuildable" → first pass has a TSX syntax error,
 *   exercising the build-fix loop; the fix pass returns compiling source.
 * - brief contains "broken"      → first pass throws at runtime,
 *   exercising the console-error inner loop; the fix pass is clean.
 * - critique rejects source without the `data-verified` marker and accepts it
 *   with it; the critique-fix pass adds the marker — one full verifier
 *   iteration. Briefs containing "perfect" carry the marker from the start.
 *
 * Output is real React/TSX that compiles with the project's Vite builder and
 * references no network resources, so the loops work offline.
 */
export class MockProvider implements LlmProvider {
  readonly name = 'mock';
  readonly models = { generator: 'mock', critic: 'mock' };

  async generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult> {
    const fixingBuild = Boolean(ctx.buildErrors?.length);
    const fixingErrors = Boolean(ctx.consoleErrors?.length);
    const fixingCritique = Boolean(ctx.critiqueIssues?.length);
    const fixingAnything = fixingBuild || fixingErrors || fixingCritique;

    // Fix passes behave like a real targeted editor: patch the previous source,
    // never regenerate (so earlier targeted edits survive the QA loops).
    if (ctx.previousSource && fixingAnything) {
      const files = { ...ctx.previousSource };
      if (fixingBuild) {
        files['src/App.tsx'] = files['src/App.tsx'].replace('\n  const oops = (;', '');
      }
      if (fixingErrors) {
        files['src/App.tsx'] = files['src/App.tsx'].replace(
          /\nif \(typeof window[\s\S]*?mock-intentional-error[\s\S]*?\}\n/,
          '\n',
        );
      }
      if (fixingCritique && !files['src/App.tsx'].includes('data-verified')) {
        files['src/App.tsx'] = files['src/App.tsx'].replace('<main className', '<main data-verified="true" className');
      }
      return { files, title: `Mock fix: ${ctx.brief.slice(0, 40)}` };
    }

    // Element-targeted comment (Claude Design inline comments): minimal edit of
    // the previous source. Supported instruction: "set text to <label>".
    if (ctx.previousSource && /change only/i.test(ctx.brief)) {
      const files = { ...ctx.previousSource };
      const setText = ctx.brief.match(/set text to\s+([^."\n]+)/i)?.[1]?.trim();
      if (setText && /button/i.test(ctx.brief)) {
        files['src/App.tsx'] = files['src/App.tsx'].replace("{saved ? 'Saved' : 'Save changes'}", `'${setText}'`);
      }
      return { files, title: `Targeted edit: ${ctx.brief.slice(0, 40)}` };
    }

    const wantUnbuildable = /unbuildable/i.test(ctx.brief) && !fixingAnything;
    const wantBroken = /broken/i.test(ctx.brief) && !fixingAnything && !wantUnbuildable;
    const verified = /perfect/i.test(ctx.brief);

    const files = appTemplate({
      brief: ctx.brief,
      unbuildable: wantUnbuildable,
      broken: wantBroken,
      verified,
      accent: ctx.designSystem?.colors?.accent ?? '#1f5f4a',
    });
    const title = `Mock design: ${ctx.brief.slice(0, 40)}`;
    if (onChunk) onChunk(files['src/App.tsx']);
    return { files, title };
  }

  /**
   * Deterministic extraction: lifts hex colors and font-family stacks straight
   * from the pasted source — mirrors the "exact values only" contract well
   * enough for tests and key-less dev.
   */
  async extractDesignSystem(source: string): Promise<ExtractionResult> {
    const hexes = [...new Set(source.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? [])];
    const fonts = [
      ...new Set(
        [...source.matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].split(',')[0].trim().replace(/["']/g, '')),
      ),
    ];
    const colors: Record<string, string> = {};
    hexes.slice(0, 6).forEach((hex, i) => {
      colors[i === 0 ? 'accent' : `color-${i + 1}`] = hex;
    });
    return {
      name: 'Extracted design system (mock)',
      colors,
      typography: { heading: fonts[0] ?? '', body: fonts[1] ?? fonts[0] ?? '' },
      rules: 'Extracted by the mock provider: exact values lifted from the pasted source.',
    };
  }

  /** Deterministic quiz: only "vague" briefs trigger clarifying questions. */
  async clarify(brief: string): Promise<string[] | null> {
    if (!/vague/i.test(brief)) return null;
    return ['Who is the primary audience?', 'Light and airy, or dark and bold?'];
  }

  /**
   * Deterministic "make tweakable": lifts the first hex color used in App.tsx
   * into --tweak-accent and exposes a spacing variable — visually identical at
   * the initial values, exactly like the real pass must be.
   */
  async makeTweakable(source: Record<string, string>): Promise<TweakableResult> {
    const files = { ...source };
    const app = files['src/App.tsx'] ?? '';
    const accent = app.match(/#[0-9a-fA-F]{6}\b/)?.[0] ?? '#1f5f4a';
    files['src/App.tsx'] = app.split(`'${accent}'`).join("'var(--tweak-accent)'");
    files['src/index.css'] =
      (files['src/index.css'] ?? '@import "tailwindcss";\n') +
      `\n:root { --tweak-accent: ${accent}; --tweak-section-gap: 1.5rem; }\nmain > section { gap: var(--tweak-section-gap); }\n`;
    return {
      files,
      tweaks: [
        { name: '--tweak-accent', label: 'Accent color', type: 'color', value: accent },
        { name: '--tweak-section-gap', label: 'Section spacing', type: 'range', value: '1.5rem', min: 0.5, max: 4, step: 0.25, unit: 'rem' },
      ],
    };
  }

  async critique(input: CritiqueInput): Promise<CritiqueResult> {
    // The marker is a JSX attribute, so it survives into the built bundle.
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

function appTemplate(opts: {
  brief: string;
  unbuildable: boolean;
  broken: boolean;
  verified: boolean;
  accent: string;
}): Record<string, string> {
  const brief = opts.brief.replace(/[\\`$]/g, '');
  return {
    'src/App.tsx': `import { useState } from 'react';
import { Card } from './components/Card';
${opts.broken ? `\nif (typeof window !== 'undefined') {\n  setTimeout(() => {\n    throw new Error('mock-intentional-error');\n  }, 0);\n}\n` : ''}
const BRIEF = ${JSON.stringify(brief)};

export default function App() {
  const [saved, setSaved] = useState(false);${opts.unbuildable ? '\n  const oops = (;' : ''}
  return (
    <main${opts.verified ? ' data-verified="true"' : ''} className="min-h-screen bg-stone-100 font-serif text-stone-900">
      <header className="border-b-4 px-8 py-16" style={{ borderColor: '${opts.accent}' }}>
        <h1 className={opts_h1}>Open Design mock artifact</h1>
        <p className="mt-2 max-w-prose text-lg">Deterministic preview generated for: {BRIEF}</p>
      </header>
      <section className="grid gap-6 p-8 md:grid-cols-2">
        <Card title="Section one">
          <p>Static placeholder content used by the test loop.</p>
        </Card>
        <Card title="Section two">
          <button
            type="button"
            onClick={() => setSaved(true)}
            className="px-6 py-3 font-semibold text-white${opts.verified ? ' focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900' : ''}"
            style={{ background: '${opts.accent}' }}
          >
            {saved ? 'Saved' : 'Save changes'}
          </button>
        </Card>
      </section>
    </main>
  );
}

const opts_h1 = '${opts.verified ? 'text-6xl' : 'text-4xl'} font-bold tracking-tight';
`,
    'src/components/Card.tsx': `import type { ReactNode } from 'react';

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border border-stone-300 bg-white p-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}
`,
    'src/index.css': `@import "tailwindcss";

@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
}
`,
  };
}
