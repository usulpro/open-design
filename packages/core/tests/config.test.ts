import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig provider/model selection (ADR-010)', () => {
  it('falls back to mock without any keys', () => {
    const config = loadConfig({});
    expect(config.llmProvider).toBe('mock');
  });

  it('prefers anthropic when its key is present', () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: 'sk-ant' });
    expect(config.llmProvider).toBe('anthropic');
    expect(config.generatorModel).toBe('claude-opus-4-8');
  });

  it('selects openrouter from its key with per-role defaults', () => {
    const config = loadConfig({ OPENROUTER_API_KEY: 'sk-or' });
    expect(config.llmProvider).toBe('openrouter');
    expect(config.generatorModel).toBe('deepseek/deepseek-chat');
    expect(config.criticModel).toBe('google/gemini-2.5-flash');
  });

  it('lets GENERATOR_MODEL and CRITIC_MODEL override independently', () => {
    const config = loadConfig({
      OPENROUTER_API_KEY: 'sk-or',
      GENERATOR_MODEL: 'moonshotai/kimi-k2',
      CRITIC_MODEL: 'qwen/qwen3-vl',
    });
    expect(config.generatorModel).toBe('moonshotai/kimi-k2');
    expect(config.criticModel).toBe('qwen/qwen3-vl');
  });

  it('honours explicit LLM_PROVIDER over key-based inference', () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: 'sk-ant', OPENROUTER_API_KEY: 'sk-or', LLM_PROVIDER: 'openrouter' });
    expect(config.llmProvider).toBe('openrouter');
  });

  it('rejects a provider whose key is missing', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'openrouter' })).toThrow(/OPENROUTER_API_KEY/);
    expect(() => loadConfig({ LLM_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ LLM_PROVIDER: 'banana' })).toThrow(/Unknown LLM_PROVIDER/);
  });
});
