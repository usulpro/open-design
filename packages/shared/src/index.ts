/**
 * Shared types between the Open Design frontend (apps/web)
 * and the generation core (packages/core).
 */

/** A design project. Projects are anonymous — separated only by URL/id. */
export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** Optional design system applied to every generation in this project. */
  designSystemId?: string;
}

/** One generated design artifact (a self-contained HTML document). */
export interface Artifact {
  id: string;
  projectId: string;
  /** Monotonically increasing revision within the project. */
  revision: number;
  /** Self-contained HTML — the Vite-built React bundle (ADR-001). Rendered in a sandboxed iframe. */
  html: string;
  /** React/TSX source the model wrote, keyed by path (src/App.tsx, …). */
  source: Record<string, string>;
  /** Short title Claude gave this revision. */
  title: string;
  createdAt: string;
  /** Critique trail from the evaluator loop. */
  iterations: IterationRecord[];
  /** Tweak sliders schema ("Make tweakable"): CSS variables exposed as controls. */
  tweaks?: TweakParam[];
}

/** One tweakable parameter — a CSS custom property surfaced as a UI control. */
export interface TweakParam {
  /** CSS variable name, e.g. "--tweak-accent". */
  name: string;
  label: string;
  type: 'color' | 'range';
  /** Current value, e.g. "#1f5f4a" or "1.5rem". */
  value: string;
  /** range-only */
  min?: number;
  max?: number;
  step?: number;
  /** Unit appended to range values, e.g. "rem", "px". */
  unit?: string;
}

/** A single pass of the generator→render→screenshot→critique loop. */
export interface IterationRecord {
  index: number;
  /** Path (relative to project dir) of the screenshot taken after rendering. */
  screenshotPath?: string;
  /** Evaluator verdict for this pass. */
  critique?: Critique;
  durationMs: number;
}

export interface Critique {
  /** 1–10 overall visual quality score from the vision critic. */
  score: number;
  /** Whether the critic accepted the design (stop iterating). */
  accept: boolean;
  /** Concrete, actionable issues found (empty when accepted). */
  issues: string[];
  /** Free-form summary of the assessment. */
  summary: string;
}

export interface ChatMessage {
  id: string;
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  /** Artifact revision produced by this assistant message, if any. */
  artifactId?: string;
  createdAt: string;
}

/** A reusable design system extracted from references (Claude Design parity). */
export interface DesignSystem {
  id: string;
  name: string;
  colors: Record<string, string>;
  typography: {
    heading: string;
    body: string;
    scale?: string;
  };
  /** Free-form rules: components, layout patterns, voice. Injected into prompts. */
  rules: string;
  createdAt: string;
}

/** Server-sent events streamed by POST /api/projects/:id/generate */
export type GenerateEvent =
  | { type: 'status'; message: string }
  | { type: 'iteration'; iteration: IterationRecord }
  | { type: 'html'; html: string; partial: boolean }
  | { type: 'critique'; critique: Critique }
  /** Clarifying-question quiz: answer and re-send the prompt with `answers`. */
  | { type: 'quiz'; questions: string[] }
  | { type: 'done'; artifact: Artifact; message: ChatMessage }
  | { type: 'error'; error: string };

export interface GenerateRequest {
  prompt: string;
  /** Continue from the latest artifact (iterate) instead of starting fresh. */
  iterate?: boolean;
  /** Element-targeted comment (Claude Design inline comments): scope the change to this selector. */
  target?: {
    selector: string;
    /** Text content of the element when selected — disambiguation for the model. */
    text?: string;
  };
  /** Answers to a previously streamed quiz — enrich the brief and skip re-quizzing. */
  answers?: Array<{ question: string; answer: string }>;
}
