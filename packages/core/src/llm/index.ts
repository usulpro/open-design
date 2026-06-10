import type { CoreConfig } from '../config.js';
import { AnthropicProvider } from './anthropic.js';
import { MockProvider } from './mock.js';
import type { LlmProvider } from './types.js';

export function createProvider(config: CoreConfig): LlmProvider {
  if (config.llmProvider === 'anthropic') {
    return new AnthropicProvider(config.anthropicApiKey!, config.model);
  }
  return new MockProvider();
}

export type { LlmProvider, GenerationContext, CritiqueInput, GenerationResult } from './types.js';
