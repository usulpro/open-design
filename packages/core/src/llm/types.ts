import type { ChatMessage, Critique, DesignSystem, TweakParam } from '@open-design/shared';

/** Everything the generator needs for one pass. */
export interface GenerationContext {
  /** The user's request for this generation. */
  brief: string;
  /** Prior conversation (already includes the brief as the last user message). */
  history: ChatMessage[];
  designSystem: DesignSystem | null;
  /** Latest artifact React source when iterating on an existing design. */
  previousSource?: Record<string, string>;
  /** Vite/TS build errors — fixing them is the task. */
  buildErrors?: string[];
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
  /** React/TSX source files keyed by path under src/. */
  files: Record<string, string>;
  title: string;
  usage?: TokenUsage;
}

/** Critique plus provider-level metadata that doesn't belong in the API contract. */
export type CritiqueResult = Critique & { usage?: TokenUsage };

/** A design-system manifest as produced by extraction (id/createdAt assigned by storage). */
export type DesignSystemDraft = Omit<DesignSystem, 'id' | 'createdAt'>;
export type ExtractionResult = DesignSystemDraft & { usage?: TokenUsage };

/** "Make tweakable" output: parameterized source + the slider schema. */
export interface TweakableResult {
  files: Record<string, string>;
  tweaks: TweakParam[];
  usage?: TokenUsage;
}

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
  /** Lift a design-system manifest from pasted CSS / tokens (exact values only). */
  extractDesignSystem(source: string): Promise<ExtractionResult>;
  /** Parameterize an artifact's source via CSS variables + emit a slider schema. */
  makeTweakable(source: Record<string, string>): Promise<TweakableResult>;
  /** Clarifying-question quiz before the first generation. null = brief is specific enough. */
  clarify(brief: string): Promise<string[] | null>;
}

/**
 * Conversation turns for a generation pass, shared by all chat-shaped providers:
 * history, then the current artifact source, then the highest-priority feedback
 * (doesn't-build beats broken-at-runtime beats ugly).
 */
export function buildGenerationTurns(
  ctx: GenerationContext,
  followups: {
    buildErrors: (errors: string[]) => string;
    consoleErrors: (errors: string[]) => string;
    critiqueIssues: (issues: string[]) => string;
  },
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const turns: Array<{ role: 'user' | 'assistant'; content: string }> = ctx.history.map((m) => ({
    role: m.role,
    content: m.content,
  }));
  if (ctx.previousSource) {
    turns.push({
      role: 'assistant',
      content: `Current version of the design:\n\n${formatSourceFiles(ctx.previousSource)}`,
    });
  }
  if (ctx.buildErrors?.length) {
    turns.push({ role: 'user', content: followups.buildErrors(ctx.buildErrors) });
  } else if (ctx.consoleErrors?.length) {
    turns.push({ role: 'user', content: followups.consoleErrors(ctx.consoleErrors) });
  } else if (ctx.critiqueIssues?.length) {
    turns.push({ role: 'user', content: followups.critiqueIssues(ctx.critiqueIssues) });
  }
  return turns;
}

/**
 * Extract React source files + preceding title line from a model response.
 * Contract (prompts/system.ts): fenced blocks whose info string carries the
 * path — ```tsx src/App.tsx … ``` — preceded by one plain title line.
 * A single pathless block is tolerated and treated as src/App.tsx.
 */
export function parseGenerationResponse(raw: string): GenerationResult {
  const files: Record<string, string> = {};
  const fenceRe = /```([a-zA-Z]*)[ \t]*([^\n`]*)\n([\s\S]*?)```/g;
  let first: RegExpExecArray | null = null;
  for (let m = fenceRe.exec(raw); m; m = fenceRe.exec(raw)) {
    first ??= m;
    const pathInfo = m[2].trim();
    const body = m[3].replace(/\s+$/, '') + '\n';
    if (pathInfo) {
      files[pathInfo] = body;
    } else if (Object.keys(files).length === 0) {
      files['src/App.tsx'] = body;
    }
  }
  if (Object.keys(files).length === 0) {
    throw new Error('Model response contained no fenced source files');
  }
  const before = raw.slice(0, first!.index).trim();
  const title = before.split('\n').filter(Boolean).at(-1)?.replace(/^#+\s*/, '').trim() || 'Untitled design';
  return { files, title };
}

/** Coerce a model-produced manifest into a well-shaped draft (models drift on types). */
export function normalizeDesignSystemDraft(raw: Partial<DesignSystemDraft> | null | undefined): DesignSystemDraft {
  const colors: Record<string, string> = {};
  if (raw?.colors && typeof raw.colors === 'object') {
    for (const [key, value] of Object.entries(raw.colors)) {
      if (typeof value === 'string' && value.trim()) colors[key] = value.trim();
    }
  }
  return {
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Extracted design system',
    colors,
    typography: {
      heading: String(raw?.typography?.heading ?? '').trim(),
      body: String(raw?.typography?.body ?? '').trim(),
    },
    rules: String(raw?.rules ?? '').trim(),
  };
}

/** Parse a make-tweakable reply: file fences + a trailing `json tweaks.json` fence. */
export function parseTweakableResponse(raw: string): Omit<TweakableResult, 'usage'> {
  const { files } = parseGenerationResponse(raw);
  const tweaksJson = files['tweaks.json'];
  delete files['tweaks.json'];
  if (!tweaksJson) throw new Error('Make-tweakable response missing the tweaks.json fence');
  let parsed: unknown;
  try {
    parsed = JSON.parse(tweaksJson);
  } catch {
    throw new Error('tweaks.json failed to parse');
  }
  if (!Array.isArray(parsed)) throw new Error('tweaks.json must be an array');
  const tweaks: TweakParam[] = parsed
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object')
    .map((t) => ({
      name: String(t.name ?? ''),
      label: String(t.label ?? t.name ?? ''),
      type: t.type === 'color' ? ('color' as const) : ('range' as const),
      value: String(t.value ?? ''),
      min: typeof t.min === 'number' ? t.min : undefined,
      max: typeof t.max === 'number' ? t.max : undefined,
      step: typeof t.step === 'number' ? t.step : undefined,
      unit: typeof t.unit === 'string' ? t.unit : undefined,
    }))
    .filter((t) => t.name.startsWith('--') && t.value);
  return { files, tweaks };
}

/** Render source files as path-annotated fences (the same shape the model emits). */
export function formatSourceFiles(files: Record<string, string>): string {
  return Object.entries(files)
    .map(([file, content]) => {
      const lang = file.endsWith('.css') ? 'css' : 'tsx';
      return `\`\`\`${lang} ${file}\n${content}\`\`\``;
    })
    .join('\n\n');
}
