/**
 * "Make tweakable" (Claude Design's Tweak sliders, per the leaked skill list and
 * community analysis: "taking the existing generated artefact, parameterising
 * it… exposing a pseudo-WYSIWYG for the parameters").
 */
export function buildTweakablePrompt(): string {
  return `Parameterize the current design WITHOUT changing how it looks right now.

1. Introduce CSS custom properties on :root in src/index.css for the 4–8 highest-leverage visual parameters of THIS design: key colors, the spacing rhythm, border radius, type scale. Initialize each to the design's current exact value.
2. Replace the corresponding hardcoded values across the source with var(...) references. Prefix every variable with --tweak-.
3. Do not add, remove, or restyle any element. The rendered result must be pixel-identical at the initial values.

Respond with:
- one short title line;
- ALL source files in full, as path-annotated fences (\`\`\`tsx src/App.tsx … \`\`\`);
- finally the slider schema as a fence: \`\`\`json tweaks.json
[{"name":"--tweak-accent","label":"Accent color","type":"color","value":"#1f5f4a"},
 {"name":"--tweak-section-gap","label":"Section spacing","type":"range","value":"1.5rem","min":0.5,"max":4,"step":0.25,"unit":"rem"}]
\`\`\`
Only "color" and "range" types. Range values are numbers + unit.`;
}
