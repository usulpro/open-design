import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/llm/mock.js';
import { parseGenerationResponse } from '../src/llm/types.js';
import { ViteArtifactBuilder } from '../src/pipeline/builder.js';

/**
 * Real Vite builds (React + Tailwind v4 + singlefile). Slower than unit tests
 * but proves the actual artifact compiler contract (ADR-001 v2).
 */
describe('ViteArtifactBuilder (real Vite)', () => {
  const builder = new ViteArtifactBuilder();

  it("compiles the mock provider's React source into one self-contained HTML file", async () => {
    const { files } = await new MockProvider().generateHtml({
      brief: 'a perfect builder smoke test',
      history: [],
      designSystem: null,
    });
    const outcome = await builder.build(files);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.html).toContain('<!DOCTYPE html>');
    // Singlefile: everything inlined, no external asset references.
    expect(outcome.html).not.toMatch(/src="\/assets\//);
    expect(outcome.html).not.toMatch(/href="\/assets\//);
    // App code and Tailwind output made it into the bundle.
    expect(outcome.html).toContain('Open Design mock artifact');
    expect(outcome.html).toContain('data-verified');
    expect(outcome.html).toContain('--tw-');
  }, 90_000);

  it('reports syntax errors instead of throwing', async () => {
    const outcome = await builder.build({
      'src/App.tsx': 'export default function App() { const oops = (; return null; }\n',
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.errors.join('\n')).toMatch(/App\.tsx|Unexpected|Expected/i);
  }, 90_000);

  it('rejects sources outside src/ and missing App.tsx', async () => {
    expect((await builder.build({ '../escape.tsx': 'x' })).ok).toBe(false);
    expect((await builder.build({ 'src/Other.tsx': 'export const x = 1;\n' })).ok).toBe(false);
  });
});

describe('parseTweakableResponse', () => {
  it('separates file fences from the tweaks.json schema', async () => {
    const { parseTweakableResponse } = await import('../src/llm/types.js');
    const raw = `Tweakable version

\`\`\`tsx src/App.tsx
export default function App() { return null; }
\`\`\`

\`\`\`json tweaks.json
[{"name":"--tweak-accent","label":"Accent","type":"color","value":"#123456"},
 {"name":"not-a-var","label":"bad","type":"range","value":"1rem"}]
\`\`\``;
    const result = parseTweakableResponse(raw);
    expect(Object.keys(result.files)).toEqual(['src/App.tsx']);
    // Invalid entries (no -- prefix) are dropped.
    expect(result.tweaks).toEqual([{ name: '--tweak-accent', label: 'Accent', type: 'color', value: '#123456', min: undefined, max: undefined, step: undefined, unit: undefined }]);
  });

  it('throws without a tweaks.json fence', async () => {
    const { parseTweakableResponse } = await import('../src/llm/types.js');
    expect(() => parseTweakableResponse('T\n```tsx src/App.tsx\nx\n```')).toThrow(/tweaks\.json/);
  });
});

describe('parseGenerationResponse (multi-file contract)', () => {
  it('parses title + path-annotated fences', () => {
    const raw = `Sleek bakery landing

\`\`\`tsx src/App.tsx
export default function App() { return null; }
\`\`\`

\`\`\`css src/index.css
@import "tailwindcss";
\`\`\``;
    const result = parseGenerationResponse(raw);
    expect(result.title).toBe('Sleek bakery landing');
    expect(Object.keys(result.files)).toEqual(['src/App.tsx', 'src/index.css']);
  });

  it('treats a single pathless block as src/App.tsx', () => {
    const result = parseGenerationResponse('Title\n```tsx\nexport default function App() { return null; }\n```');
    expect(result.files['src/App.tsx']).toContain('export default');
  });

  it('throws when no fenced files are present', () => {
    expect(() => parseGenerationResponse('just prose')).toThrow(/no fenced source files/);
  });
});
