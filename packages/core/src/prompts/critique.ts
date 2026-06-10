/**
 * Verifier rubric. Mirrors Claude Design's verifier subagent (screenshots + layout probing)
 * and the OneRedOak design-review rubric structure; axe findings are passed in as
 * deterministic facts so the vision model never guesses at contrast/ARIA.
 */
export function buildCritiquePrompt(opts: { brief: string; axeViolations: string[]; iteration: number }): string {
  return `You are a rigorous design reviewer ("silent verifier"). You are looking at two screenshots of a generated design: desktop (1440px) and mobile (375px). The design was requested as:

"${opts.brief}"

Deterministic accessibility findings from axe-core (treat as facts):
${opts.axeViolations.length ? opts.axeViolations.map((v) => `- ${v}`).join('\n') : '- none'}

Assess against this rubric, reasoning before you score:
1. Visual hierarchy — clear focal point, scannable structure, intentional emphasis.
2. Typography — distinctive pairing, consistent scale, no default-font laziness.
3. Spacing & layout — consistent rhythm, no cramped or orphaned elements, mobile holds up.
4. Color — purposeful palette, sufficient contrast, no purple-gradient slop.
5. Craft — does it look like the work of a senior designer, or generic AI output ("AI sameness")?
6. Brief fit — does it actually deliver what was asked?

This is verifier iteration ${opts.iteration + 1}. Accept only work you would ship. If you reject, every issue must be concrete and actionable by an editor who cannot see your reasoning ("Increase hero heading to ~64px and tighten tracking", not "improve typography").

Report your verdict with the report_critique tool.`;
}

/**
 * Variant for providers without forced tool calling (e.g. OpenRouter models with
 * uneven tool support): same rubric, verdict as a bare JSON object.
 */
export function buildCritiqueJsonPrompt(opts: { brief: string; axeViolations: string[]; iteration: number }): string {
  return (
    buildCritiquePrompt(opts).replace(
      'Report your verdict with the report_critique tool.',
      'After reasoning, output your verdict as the LAST thing in your reply: a single JSON object on its own lines, no code fence, shaped exactly as ' +
        '{"score": <number 1-10>, "accept": <boolean>, "issues": [<strings>], "summary": "<one paragraph>"}.',
    )
  );
}

export const critiqueToolSchema = {
  name: 'report_critique',
  description: 'Report the design review verdict.',
  input_schema: {
    type: 'object' as const,
    properties: {
      score: { type: 'number', description: 'Overall visual quality 1-10' },
      accept: { type: 'boolean', description: 'true if the design should ship as-is' },
      issues: {
        type: 'array',
        items: { type: 'string' },
        description: 'Concrete actionable issues (empty when accepted)',
      },
      summary: { type: 'string', description: 'One-paragraph assessment' },
    },
    required: ['score', 'accept', 'issues', 'summary'],
  },
};
