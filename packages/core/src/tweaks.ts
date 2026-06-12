import type { TweakParam } from '@open-design/shared';

/**
 * Apply slider values deterministically (no LLM): rewrite the --tweak-* values
 * in src/index.css. The artifact was parameterized by the make-tweakable pass,
 * so a value swap is a pure string operation.
 */
export function applyTweakValues(
  source: Record<string, string>,
  values: Record<string, string>,
): Record<string, string> {
  let css = source['src/index.css'] ?? '';
  for (const [name, value] of Object.entries(values)) {
    if (!/^--[a-zA-Z0-9-]+$/.test(name)) continue;
    if (/[;{}]/.test(value)) continue; // no CSS injection through values
    css = css.replace(new RegExp(`(${name}\\s*:\\s*)[^;]+`), `$1${value}`);
  }
  return { ...source, 'src/index.css': css };
}

/** Update the schema's current values to match what was applied. */
export function mergeTweakValues(tweaks: TweakParam[], values: Record<string, string>): TweakParam[] {
  return tweaks.map((t) => (values[t.name] ? { ...t, value: values[t.name] } : t));
}
