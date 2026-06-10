import path from 'node:path';

export interface CoreConfig {
  port: number;
  dataDir: string;
  /** 'anthropic' | 'mock'. Falls back to mock when no API key is present. */
  llmProvider: 'anthropic' | 'mock';
  anthropicApiKey?: string;
  model: string;
  /** Max fix rounds for the cheap console-error inner loop (clone of `done`). */
  innerLoopMax: number;
  /** Max verifier iterations (clone of `fork_verifier_agent`; Anthropic's harness uses 5–15). */
  verifierMaxIterations: number;
  /** Serve apps/web/dist and run without watchers. */
  production: boolean;
  webDistDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CoreConfig {
  const anthropicApiKey = env.ANTHROPIC_API_KEY;
  const requested = env.LLM_PROVIDER ?? (anthropicApiKey ? 'anthropic' : 'mock');
  if (requested !== 'anthropic' && requested !== 'mock') {
    throw new Error(`Unknown LLM_PROVIDER "${requested}" (expected "anthropic" or "mock")`);
  }
  if (requested === 'anthropic' && !anthropicApiKey) {
    throw new Error('LLM_PROVIDER=anthropic requires ANTHROPIC_API_KEY');
  }
  const root = path.resolve(import.meta.dirname, '../../..');
  return {
    port: Number(env.PORT ?? 8787),
    dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(root, 'data'),
    llmProvider: requested,
    anthropicApiKey,
    model: env.OPEN_DESIGN_MODEL ?? 'claude-opus-4-8',
    innerLoopMax: Number(env.INNER_LOOP_MAX ?? 2),
    verifierMaxIterations: Number(env.VERIFIER_MAX_ITERATIONS ?? 3),
    production: env.NODE_ENV === 'production',
    webDistDir: env.WEB_DIST_DIR ?? path.join(root, 'apps/web/dist'),
  };
}
