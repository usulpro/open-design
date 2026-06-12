import { buildBuildErrorFollowup, buildConsoleErrorFollowup, buildCritiqueFollowup, buildSystemPrompt } from '../prompts/system.js';
import { buildCritiqueJsonPrompt } from '../prompts/critique.js';
import { buildExtractionJsonPrompt } from '../prompts/extract.js';
import { buildClarifyPrompt, parseClarifyResponse } from '../prompts/clarify.js';
import { buildTweakablePrompt } from '../prompts/tweakable.js';
import type {
  CritiqueInput,
  CritiqueResult,
  ExtractionResult,
  GenerationContext,
  GenerationResult,
  LlmProvider,
  TokenUsage,
  TweakableResult,
} from './types.js';
import {
  buildGenerationTurns,
  formatSourceFiles,
  normalizeDesignSystemDraft,
  parseGenerationResponse,
  parseTweakableResponse,
} from './types.js';

export interface OpenRouterOptions {
  apiKey: string;
  /** OpenAI-compatible endpoint; defaults to OpenRouter. Also works with direct
   *  DeepSeek/Qwen/Moonshot/GLM endpoints or a local vLLM/Ollama gateway. */
  baseUrl: string;
  generatorModel: string;
  /** MUST be vision-capable — it judges screenshots. */
  criticModel: string;
  fetchImpl?: typeof fetch;
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | Array<Record<string, unknown>>;
}

interface ChatResponse {
  choices: Array<{ message: { content: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * OpenAI-compatible provider (ADR-010: model flexibility). One implementation
 * covers OpenRouter's whole catalog — switch generator/critic models via env
 * without code changes. Critique uses prompt-shaped JSON instead of forced tool
 * calling because tool support is uneven across catalog models.
 */
export class OpenRouterProvider implements LlmProvider {
  readonly name = 'openrouter';
  readonly models: { generator: string; critic: string };
  private fetchImpl: typeof fetch;

  constructor(private opts: OpenRouterOptions) {
    this.models = { generator: opts.generatorModel, critic: opts.criticModel };
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private async chat(model: string, messages: ChatMessage[], maxTokens: number): Promise<{ text: string; usage?: TokenUsage }> {
    // Catalog models get rate-limited upstream routinely (429) — retry with backoff.
    const delaysMs = [2_000, 8_000, 20_000];
    let res: Response;
    for (let attempt = 0; ; attempt++) {
      res = await this.fetchImpl(`${this.opts.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.opts.apiKey}`,
          'Content-Type': 'application/json',
          // OpenRouter attribution headers (ignored by other gateways).
          'HTTP-Referer': 'https://github.com/open-design',
          'X-Title': 'Open Design',
        },
        body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
      });
      const retryable = res.status === 429 || res.status >= 500;
      if (res.ok || !retryable || attempt >= delaysMs.length) break;
      const retryAfter = Number(res.headers.get('retry-after'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : delaysMs[attempt];
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`OpenRouter request failed (${res.status}) for model ${model}: ${body.slice(0, 500)}`);
    }
    // Gateways occasionally return 200 with a truncated/empty body — surface it
    // as a normal error instead of a bare JSON SyntaxError.
    const rawBody = await res.text().catch(() => '');
    let data: ChatResponse;
    try {
      data = JSON.parse(rawBody) as ChatResponse;
    } catch {
      throw new Error(`OpenRouter returned a non-JSON body for model ${model}: ${rawBody.slice(0, 200)}`);
    }
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text) {
      throw new Error(`OpenRouter returned an empty completion for model ${model}`);
    }
    const usage = data.usage
      ? { inputTokens: data.usage.prompt_tokens ?? 0, outputTokens: data.usage.completion_tokens ?? 0 }
      : undefined;
    return { text, usage };
  }

  async generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult> {
    const messages: ChatMessage[] = [
      { role: 'system', content: buildSystemPrompt(ctx.designSystem) },
      ...buildGenerationTurns(ctx, {
        buildErrors: buildBuildErrorFollowup,
        consoleErrors: buildConsoleErrorFollowup,
        critiqueIssues: buildCritiqueFollowup,
      }),
    ];
    const { text, usage } = await this.chat(this.models.generator, messages, 32000);
    if (onChunk) onChunk(text);
    return { ...parseGenerationResponse(text), usage };
  }

  async makeTweakable(source: Record<string, string>): Promise<TweakableResult> {
    const { text, usage } = await this.chat(
      this.models.generator,
      [
        {
          role: 'user',
          content: `Current version of the design:\n\n${formatSourceFiles(source)}\n\n${buildTweakablePrompt()}`,
        },
      ],
      32000,
    );
    return { ...parseTweakableResponse(text), usage };
  }

  async clarify(brief: string): Promise<string[] | null> {
    const { text } = await this.chat(this.models.generator, [{ role: 'user', content: buildClarifyPrompt(brief) }], 500);
    return parseClarifyResponse(text);
  }

  async extractDesignSystem(source: string): Promise<ExtractionResult> {
    const { text, usage } = await this.chat(
      this.models.generator,
      [{ role: 'user', content: buildExtractionJsonPrompt(source) }],
      3000,
    );
    return { ...normalizeDesignSystemDraft(extractTrailingJson(text) as never), usage };
  }

  async critique(input: CritiqueInput): Promise<CritiqueResult> {
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${input.screenshots.desktop.toString('base64')}` },
          },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${input.screenshots.mobile.toString('base64')}` },
          },
          {
            type: 'text',
            text: buildCritiqueJsonPrompt({
              brief: input.brief,
              axeViolations: input.axeViolations,
              iteration: input.iteration,
            }),
          },
        ],
      },
    ];
    const { text, usage } = await this.chat(this.models.critic, messages, 2000);
    try {
      return { ...extractCritiqueJson(text), usage };
    } catch {
      // Catalog critics sometimes reply in prose despite instructions — one
      // stern retry asking to convert their own assessment to the JSON shape.
      const retry = await this.chat(
        this.models.critic,
        [
          ...messages,
          { role: 'assistant', content: text },
          {
            role: 'user',
            content:
              'Convert your assessment above into ONLY the JSON object: {"score": <number 1-10>, "accept": <boolean>, "issues": [<strings>], "summary": "<one paragraph>"}. No other text.',
          },
        ],
        1000,
      );
      const verdict = extractCritiqueJson(retry.text);
      return {
        ...verdict,
        usage: usage && retry.usage
          ? { inputTokens: usage.inputTokens + retry.usage.inputTokens, outputTokens: usage.outputTokens + retry.usage.outputTokens }
          : usage ?? retry.usage,
      };
    }
  }
}

/** Pull the trailing JSON object out of a free-form reply (models love to add prose and fences). */
export function extractTrailingJson(text: string): Record<string, unknown> {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const end = cleaned.lastIndexOf('}');
  // The payload is the LAST object; reasoning prose before it may contain braces,
  // so try the tightest candidate first, then widen to the first opening brace.
  const starts = [cleaned.lastIndexOf('{', end), cleaned.indexOf('{')];
  for (const start of starts) {
    if (start === -1 || end === -1 || start > end) continue;
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    } catch {
      // try the wider candidate
    }
  }
  throw new Error(`Reply contained no parseable JSON object: ${text.slice(0, 200)}`);
}

export function extractCritiqueJson(text: string): Omit<CritiqueResult, 'usage'> {
  const parsed = extractTrailingJson(text);
  return {
    score: Number(parsed.score),
    accept: Boolean(parsed.accept),
    issues: Array.isArray(parsed.issues) ? parsed.issues.map(String) : [],
    summary: String(parsed.summary ?? ''),
  };
}
