import type { TweakParam } from '@open-design/shared';

interface Props {
  tweaks: TweakParam[];
  values: Record<string, string>;
  busy: boolean;
  onChange: (name: string, value: string) => void;
  onApply: () => void;
}

/** Tweak sliders (Claude Design parity): live CSS-variable controls over the canvas. */
export default function TweaksBar({ tweaks, values, busy, onChange, onApply }: Props) {
  return (
    <div
      data-testid="tweaks-bar"
      className="flex flex-wrap items-center gap-4 border-b px-4 py-2 text-sm"
      style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)' }}
    >
      {tweaks.map((tweak) => {
        const value = values[tweak.name] ?? tweak.value;
        return (
          <label key={tweak.name} className="flex items-center gap-2">
            {tweak.label}
            {tweak.type === 'color' ? (
              <input
                type="color"
                value={value}
                onChange={(e) => onChange(tweak.name, e.target.value)}
                aria-label={tweak.label}
              />
            ) : (
              <>
                <input
                  type="range"
                  min={tweak.min ?? 0}
                  max={tweak.max ?? 10}
                  step={tweak.step ?? 0.1}
                  value={parseFloat(value) || 0}
                  onChange={(e) => onChange(tweak.name, `${e.target.value}${tweak.unit ?? ''}`)}
                  aria-label={tweak.label}
                />
                <span className="w-14 text-xs" style={{ color: 'var(--od-muted)' }}>
                  {value}
                </span>
              </>
            )}
          </label>
        );
      })}
      <button
        type="button"
        onClick={onApply}
        disabled={busy}
        className="ml-auto px-3 py-1 font-semibold text-black disabled:opacity-40"
        style={{ background: 'var(--od-accent)' }}
      >
        Apply tweaks
      </button>
    </div>
  );
}
