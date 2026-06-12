import path from 'node:path';

/** Load the repo-root .env into process.env (no-op when absent). Call from entry points. */
export function loadDotenv(): void {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
  } catch {
    // no .env — fine, mock provider covers key-less runs
  }
}

export type ProviderName = 'anthropic' | 'openrouter' | 'mock';

export interface CoreConfig {
  port: number;
  dataDir: string;
  llmProvider: ProviderName;
  anthropicApiKey?: string;
  openrouterApiKey?: string;
  openrouterBaseUrl: string;
  /** Model used for design generation. Switchable per ADR-010 (model flexibility). */
  generatorModel: string;
  /** Vision model used for the verifier critique. May differ from the generator. */
  criticModel: string;
  /** Max fix rounds for the cheap console-error inner loop (clone of `done`). */
  innerLoopMax: number;
  /** Max verifier iterations (clone of `fork_verifier_agent`; Anthropic's harness uses 5–15). */
  verifierMaxIterations: number;
  /** Serve apps/web/dist and run without watchers. */
  production: boolean;
  webDistDir: string;
}

const DEFAULT_MODELS: Record<ProviderName, { generator: string; critic: string }> = {
  anthropic: { generator: 'claude-opus-4-8', critic: 'claude-opus-4-8' },
  // OpenRouter slugs — override via GENERATOR_MODEL / CRITIC_MODEL; the critic
  // MUST be a vision-capable model (it judges screenshots).
  // kimi-k2.5 won the 2026-06-12 model matrix (docs/EVALS-LOG.md): avg 8.9/10,
  // 100% accept rate vs 7.7 (deepseek-v3.2) and 7.5 (glm-4.7).
  openrouter: { generator: 'moonshotai/kimi-k2.5', critic: 'google/gemini-2.5-flash' },
  mock: { generator: 'mock', critic: 'mock' },
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CoreConfig {
  const anthropicApiKey = env.ANTHROPIC_API_KEY;
  const openrouterApiKey = env.OPENROUTER_API_KEY;
  const requested =
    env.LLM_PROVIDER ?? (anthropicApiKey ? 'anthropic' : openrouterApiKey ? 'openrouter' : 'mock');
  if (requested !== 'anthropic' && requested !== 'openrouter' && requested !== 'mock') {
    throw new Error(`Unknown LLM_PROVIDER "${requested}" (expected "anthropic", "openrouter" or "mock")`);
  }
  if (requested === 'anthropic' && !anthropicApiKey) {
    throw new Error('LLM_PROVIDER=anthropic requires ANTHROPIC_API_KEY');
  }
  if (requested === 'openrouter' && !openrouterApiKey) {
    throw new Error('LLM_PROVIDER=openrouter requires OPENROUTER_API_KEY');
  }
  const defaults = DEFAULT_MODELS[requested];
  const root = path.resolve(import.meta.dirname, '../../..');
  return {
    port: Number(env.PORT ?? 8787),
    dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(root, 'data'),
    llmProvider: requested,
    anthropicApiKey,
    openrouterApiKey,
    openrouterBaseUrl: env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
    generatorModel: env.GENERATOR_MODEL ?? env.OPEN_DESIGN_MODEL ?? defaults.generator,
    criticModel: env.CRITIC_MODEL ?? env.OPEN_DESIGN_MODEL ?? defaults.critic,
    innerLoopMax: Number(env.INNER_LOOP_MAX ?? 2),
    verifierMaxIterations: Number(env.VERIFIER_MAX_ITERATIONS ?? 3),
    production: env.NODE_ENV === 'production',
    webDistDir: env.WEB_DIST_DIR ?? path.join(root, 'apps/web/dist'),
  };
}
