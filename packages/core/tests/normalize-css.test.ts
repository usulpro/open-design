import { describe, expect, it } from 'vitest';
import { normalizeIndexCss } from '../src/pipeline/builder.js';

describe('normalizeIndexCss', () => {
  it('adds the Tailwind import when missing', () => {
    expect(normalizeIndexCss(undefined)).toMatch(/^@import "tailwindcss";\n/);
    expect(normalizeIndexCss('.a { color: red; }')).toMatch(/^@import "tailwindcss";\n\.a/);
  });

  it('hoists mid-file @import rules above other rules, Tailwind first', () => {
    const css = `.hero { font-size: 4rem; }
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk&display=swap');
.body { line-height: 1.6; }`;
    const out = normalizeIndexCss(css);
    const lines = out.split('\n');
    expect(lines[0]).toBe('@import "tailwindcss";');
    expect(lines[1]).toContain('fonts.googleapis.com');
    expect(out.indexOf('@import url')).toBeLessThan(out.indexOf('.hero'));
  });

  it('keeps semicolons inside quoted Google Fonts URLs intact (real-eval regression)', () => {
    const css = `@import url('https://fonts.googleapis.com/css2?family=Jost:ital,wght@0,400;0,700;1,400&display=swap');
.hero { font-weight: 700; }`;
    const out = normalizeIndexCss(css);
    expect(out).toContain("wght@0,400;0,700;1,400&display=swap');");
    expect(out.indexOf('fonts.googleapis')).toBeLessThan(out.indexOf('.hero'));
    // The body must not retain a truncated tail of the import.
    expect(out).not.toMatch(/^\s*0,700/m);
  });

  it('does not duplicate an existing Tailwind import', () => {
    const out = normalizeIndexCss('@import "tailwindcss";\n.x { color: blue; }');
    expect(out.match(/tailwindcss/g)).toHaveLength(1);
  });
});
