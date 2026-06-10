import Anthropic from '@anthropic-ai/sdk';
import type { Critique } from '@open-design/shared';
import { buildConsoleErrorFollowup, buildCritiqueFollowup, buildSystemPrompt } from '../prompts/system.js';
import { buildCritiquePrompt, critiqueToolSchema } from '../prompts/critique.js';
import type { CritiqueInput, GenerationContext, GenerationResult, LlmProvider } from './types.js';
import { parseGenerationResponse } from './types.js';

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private client: Anthropic;

  constructor(
    apiKey: string,
    private model: string,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async generateHtml(ctx: GenerationContext, onChunk?: (text: string) => void): Promise<GenerationResult> {
    const messages: Anthropic.MessageParam[] = ctx.history.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    if (ctx.previousHtml) {
      messages.push({
        role: 'assistant',
        content: `Current version of the design:\n\`\`\`html\n${ctx.previousHtml}\n\`\`\``,
      });
    }
    if (ctx.consoleErrors?.length) {
      messages.push({ role: 'user', content: buildConsoleErrorFollowup(ctx.consoleErrors) });
    } else if (ctx.critiqueIssues?.length) {
      messages.push({ role: 'user', content: buildCritiqueFollowup(ctx.critiqueIssues) });
    }

    const stream = this.client.messages.stream({
      model: this.model,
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
    return parseGenerationResponse(raw);
  }

  async critique(input: CritiqueInput): Promise<Critique> {
    const response = await this.client.messages.create({
      model: this.model,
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
    const verdict = toolUse.input as Critique;
    return {
      score: Number(verdict.score),
      accept: Boolean(verdict.accept),
      issues: Array.isArray(verdict.issues) ? verdict.issues.map(String) : [],
      summary: String(verdict.summary ?? ''),
    };
  }
}
