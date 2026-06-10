import type { ChatMessage, Critique, DesignSystem } from '@open-design/shared';

/** Everything the generator needs for one pass. */
export interface GenerationContext {
  /** The user's request for this generation. */
  brief: string;
  /** Prior conversation (already includes the brief as the last user message). */
  history: ChatMessage[];
  designSystem: DesignSystem | null;
  /** Latest artifact HTML when iterating on an existing design. */
  previousHtml?: string;
  /** Console errors from the inner loop — fixing them is the task. */
  consoleErrors?: string[];
  /** Reviewer issues from the verifier — fixing them is the task. */
  critiqueIssues?: string[];
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface GenerationResult {
  html: string;
  title: string;
  usage?: TokenUsage;
}

/** Critique plus provider-level metadata that doesn't belong in the API contract. */
export type CritiqueResult = Critique & { usage?: TokenUsage };

export interface CritiqueInput {
  brief: string;
  html: string;
  screenshots: { desktop: Buffer; mobile: Buffer };
  axeViolations: string[];
  /** 0-based verifier iteration index. */
  iteration: number;
}

export interface LlmProvider {
  readonly name: string;
  /** Models this provider will use, for telemetry. */
  readonly models: { generator: string; critic: string };
  generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult>;
  critique(input: CritiqueInput): Promise<CritiqueResult>;
}

/**
 * Conversation turns for a generation pass, shared by all chat-shaped providers:
 * history, then the current artifact, then the highest-priority feedback
 * (console errors beat reviewer critique — broken beats ugly).
 */
export function buildGenerationTurns(
  ctx: GenerationContext,
  followups: { consoleErrors: (errors: string[]) => string; critiqueIssues: (issues: string[]) => string },
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const turns: Array<{ role: 'user' | 'assistant'; content: string }> = ctx.history.map((m) => ({
    role: m.role,
    content: m.content,
  }));
  if (ctx.previousHtml) {
    turns.push({
      role: 'assistant',
      content: `Current version of the design:\n\`\`\`html\n${ctx.previousHtml}\n\`\`\``,
    });
  }
  if (ctx.consoleErrors?.length) {
    turns.push({ role: 'user', content: followups.consoleErrors(ctx.consoleErrors) });
  } else if (ctx.critiqueIssues?.length) {
    turns.push({ role: 'user', content: followups.critiqueIssues(ctx.critiqueIssues) });
  }
  return turns;
}

/** Extract the single ```html fenced document + preceding title line from a model response. */
export function parseGenerationResponse(raw: string): GenerationResult {
  const fence = raw.match(/```html\s*\n([\s\S]*?)```/);
  const html = fence ? fence[1].trim() : raw.includes('<!DOCTYPE') ? raw.slice(raw.indexOf('<!DOCTYPE')).trim() : '';
  if (!html) throw new Error('Model response contained no HTML document');
  const before = fence ? raw.slice(0, fence.index).trim() : '';
  const title = before.split('\n').filter(Boolean).at(-1)?.replace(/^#+\s*/, '').trim() || 'Untitled design';
  return { html, title };
}
