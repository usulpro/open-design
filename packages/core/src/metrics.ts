import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * One line per pipeline run, appended to <dataDir>/runs.jsonl.
 * This is the raw material for the tuning loop (docs/EVALS.md): every metric an
 * agent needs to compare prompts/models/pipeline changes without re-reading code.
 */
export interface RunRecord {
  runId: string;
  ts: string;
  projectId: string;
  artifactId: string | null;
  brief: string;
  provider: string;
  generatorModel: string;
  criticModel: string;
  /** Fix rounds consumed by the Vite build-error loop (generator emitted non-compiling code). */
  buildFixRounds: number;
  /** Fix rounds consumed by the console-error inner loop. */
  innerLoopRounds: number;
  /** Verifier passes executed (length of critique trail). */
  verifierIterations: number;
  /** Critique scores in order; last one belongs to the delivered artifact. */
  scores: number[];
  /** Whether the verifier accepted (false = iteration cap reached). */
  accepted: boolean;
  /** axe-core violation count on the delivered artifact. */
  axeViolations: number;
  htmlBytes: number;
  generationCalls: number;
  critiqueCalls: number;
  tokens: { input: number; output: number };
  durationMs: number;
  error: string | null;
}

export class RunLog {
  constructor(private dataDir: string) {}

  file(): string {
    return path.join(this.dataDir, 'runs.jsonl');
  }

  async append(record: RunRecord): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.appendFile(this.file(), JSON.stringify(record) + '\n', 'utf8');
  }

  async readAll(): Promise<RunRecord[]> {
    try {
      const raw = await fs.readFile(this.file(), 'utf8');
      return raw
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as RunRecord);
    } catch {
      return [];
    }
  }
}
