import Anthropic from '@anthropic-ai/sdk';
import { buildBuildErrorFollowup, buildConsoleErrorFollowup, buildCritiqueFollowup, buildSystemPrompt } from '../prompts/system.js';
import { buildCritiquePrompt, critiqueToolSchema } from '../prompts/critique.js';
import { buildExtractionPrompt, extractToolSchema } from '../prompts/extract.js';
import { buildClarifyPrompt, parseClarifyResponse } from '../prompts/clarify.js';
import { buildTweakablePrompt } from '../prompts/tweakable.js';
import type {
  CritiqueInput,
  CritiqueResult,
  ExtractionResult,
  GenerationContext,
  GenerationResult,
  LlmProvider,
  TweakableResult,
} from './types.js';
import {
  buildGenerationTurns,
  formatSourceFiles,
  normalizeDesignSystemDraft,
  parseGenerationResponse,
  parseTweakableResponse,
} from './types.js';

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  readonly models: { generator: string; critic: string };
  private client: Anthropic;

  constructor(apiKey: string, generatorModel: string, criticModel: string) {
    this.client = new Anthropic({ apiKey });
    this.models = { generator: generatorModel, critic: criticModel };
  }

  async generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult> {
    const messages: Anthropic.MessageParam[] = buildGenerationTurns(ctx, {
      buildErrors: buildBuildErrorFollowup,
      consoleErrors: buildConsoleErrorFollowup,
      critiqueIssues: buildCritiqueFollowup,
    });

    const stream = this.client.messages.stream({
      model: this.models.generator,
      max_tokens: 32000,
      system: buildSystemPrompt(ctx.designSystem),
      messages,
    });
    if (onChunk) stream.on('text', onChunk);
    const final = await stream.finalMessage();
    const raw = final.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return {
      ...parseGenerationResponse(raw),
      usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens },
    };
  }

  async makeTweakable(source: Record<string, string>): Promise<TweakableResult> {
    const response = await this.client.messages.create({
      model: this.models.generator,
      max_tokens: 32000,
      messages: [
        {
          role: 'user',
          content: `Current version of the design:\n\n${formatSourceFiles(source)}\n\n${buildTweakablePrompt()}`,
        },
      ],
    });
    const raw = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return {
      ...parseTweakableResponse(raw),
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }

  async clarify(brief: string): Promise<string[] | null> {
    const response = await this.client.messages.create({
      model: this.models.generator,
      max_tokens: 500,
      messages: [{ role: 'user', content: buildClarifyPrompt(brief) }],
    });
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return parseClarifyResponse(text);
  }

  async extractDesignSystem(source: string): Promise<ExtractionResult> {
    const response = await this.client.messages.create({
      model: this.models.generator,
      max_tokens: 3000,
      tools: [extractToolSchema],
      tool_choice: { type: 'tool', name: 'report_design_system' },
      messages: [{ role: 'user', content: buildExtractionPrompt(source) }],
    });
    const toolUse = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!toolUse) throw new Error('Extraction response contained no tool call');
    const draft = toolUse.input as ExtractionResult;
    return {
      ...normalizeDesignSystemDraft(draft),
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }

  async critique(input: CritiqueInput): Promise<CritiqueResult> {
    const response = await this.client.messages.create({
      model: this.models.critic,
      max_tokens: 2000,
      tools: [critiqueToolSchema],
      tool_choice: { type: 'tool', name: 'report_critique' },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: input.screenshots.desktop.toString('base64') },
            },
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: input.screenshots.mobile.toString('base64') },
            },
            {
              type: 'text',
              text: buildCritiquePrompt({
                brief: input.brief,
                axeViolations: input.axeViolations,
                iteration: input.iteration,
              }),
            },
          ],
        },
      ],
    });
    const toolUse = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!toolUse) throw new Error('Critique response contained no tool call');
    const verdict = toolUse.input as CritiqueResult;
    return {
      score: Number(verdict.score),
      accept: Boolean(verdict.accept),
      issues: Array.isArray(verdict.issues) ? verdict.issues.map(String) : [],
      summary: String(verdict.summary ?? ''),
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }
}
