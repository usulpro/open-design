import type { CoreConfig } from '../config.js';
import { AnthropicProvider } from './anthropic.js';
import { MockProvider } from './mock.js';
import { OpenRouterProvider } from './openrouter.js';
import type { LlmProvider } from './types.js';

/** Provider/model selection lives entirely in config (ADR-010) — evals construct
 *  configs programmatically to compare models. */
export function createProvider(config: CoreConfig): LlmProvider {
  switch (config.llmProvider) {
    case 'anthropic':
      return new AnthropicProvider(config.anthropicApiKey!, config.generatorModel, config.criticModel);
    case 'openrouter':
      return new OpenRouterProvider({
        apiKey: config.openrouterApiKey!,
        baseUrl: config.openrouterBaseUrl,
        generatorModel: config.generatorModel,
        criticModel: config.criticModel,
      });
    case 'mock':
      return new MockProvider();
  }
}

export type { LlmProvider, GenerationContext, CritiqueInput, GenerationResult, CritiqueResult, TokenUsage } from './types.js';
