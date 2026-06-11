/**
 * Design-system extraction (Claude Design's headline onboarding feature).
 * Per the leaked prompt: "lift exact values: hex codes, spacing scales,
 * font stacks, border radii" — never approximate.
 */
export function buildExtractionPrompt(source: string): string {
  return `You are extracting a reusable design system from a team's real styling source (CSS, design tokens, or a style dump). Lift EXACT values — hex codes, font stacks, spacing scales, border radii. Never approximate, never invent values that are not present.

Produce:
- name: a short name for the system (from comments/branding if present, else descriptive).
- colors: the distinct meaningful colors, keyed by role. Use "accent" for the most distinctive brand/action color; sensible role names for the rest (background, surface, text, muted, …). Skip near-duplicates.
- typography: heading and body font families (first family in each stack, exact spelling); add the rest of the stack to rules if notable.
- rules: everything else worth enforcing, as terse imperative lines — spacing scale, border radii, shadows, layout patterns, do/don't observations.

Source:
\`\`\`
${source}
\`\`\`

Report the manifest with the report_design_system tool.`;
}

export const extractToolSchema = {
  name: 'report_design_system',
  description: 'Report the extracted design system manifest.',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: { type: 'string' },
      colors: { type: 'object', additionalProperties: { type: 'string' } },
      typography: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['heading', 'body'],
      },
      rules: { type: 'string' },
    },
    required: ['name', 'colors', 'typography', 'rules'],
  },
};

/** Variant for providers without forced tool calling. */
export function buildExtractionJsonPrompt(source: string): string {
  return buildExtractionPrompt(source).replace(
    'Report the manifest with the report_design_system tool.',
    'After reasoning, output the manifest as the LAST thing in your reply: a single JSON object, no code fence, shaped exactly as {"name": "...", "colors": {"accent": "#...", ...}, "typography": {"heading": "...", "body": "..."}, "rules": "..."}.',
  );
}
