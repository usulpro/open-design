import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';

interface Props {
  projectId: string;
}

interface ColorRow {
  name: string;
  value: string;
}

/**
 * Per-project design system editor (Claude Design parity: the manifest is
 * injected into every generation). Edits the existing GET/PUT API.
 */
export default function DesignSystemPanel({ projectId }: Props) {
  const [name, setName] = useState('');
  const [colors, setColors] = useState<ColorRow[]>([{ name: 'accent', value: '' }]);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [rules, setRules] = useState('');
  const [pasted, setPasted] = useState('');
  const [state, setState] = useState<'loading' | 'idle' | 'saving' | 'extracting' | 'saved' | 'extracted' | 'error'>('loading');

  const fillFrom = (ds: { name: string; colors: Record<string, string>; typography: { heading: string; body: string }; rules: string }) => {
    setName(ds.name);
    const rows = Object.entries(ds.colors).map(([n, v]) => ({ name: n, value: v }));
    setColors(rows.length ? rows : [{ name: 'accent', value: '' }]);
    setHeading(ds.typography.heading);
    setBody(ds.typography.body);
    setRules(ds.rules);
  };

  useEffect(() => {
    api
      .getDesignSystem(projectId)
      .then((ds) => {
        if (ds) fillFrom(ds);
        setState('idle');
      })
      .catch(() => setState('error'));
  }, [projectId]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setState('saving');
    try {
      await api.saveDesignSystem(projectId, {
        name: name.trim() || 'Untitled design system',
        colors: Object.fromEntries(colors.filter((c) => c.name.trim() && c.value.trim()).map((c) => [c.name.trim(), c.value.trim()])),
        typography: { heading: heading.trim(), body: body.trim() },
        rules,
      });
      setState('saved');
    } catch {
      setState('error');
    }
  }

  async function onExtract() {
    if (!pasted.trim()) return;
    setState('extracting');
    try {
      const ds = await api.extractDesignSystem(projectId, pasted);
      fillFrom(ds);
      setState('extracted');
    } catch {
      setState('error');
    }
  }

  const setColor = (i: number, patch: Partial<ColorRow>) =>
    setColors((prev) => prev.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));

  const inputStyle = { borderColor: 'var(--od-border)' };

  return (
    <details className="relative">
      <summary
        className="cursor-pointer list-none border px-3 py-1 text-sm select-none focus-visible:ring-2"
        style={inputStyle}
      >
        Design system ▾
      </summary>
      <form
        onSubmit={onSave}
        aria-label="Design system editor"
        className="absolute right-0 z-10 mt-1 flex w-80 flex-col gap-2 border p-3 text-sm"
        style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)' }}
      >
        <label className="flex flex-col gap-1">
          Paste CSS or tokens
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={3}
            placeholder=":root { --brand: #0a2540; } h1 { font-family: Fraunces; }"
            className="resize-none border bg-transparent px-2 py-1 font-mono text-xs"
            style={inputStyle}
          />
        </label>
        <button
          type="button"
          onClick={onExtract}
          disabled={state === 'extracting' || !pasted.trim()}
          className="self-start border px-3 py-1 text-sm disabled:opacity-40"
          style={inputStyle}
        >
          {state === 'extracting' ? 'Extracting…' : 'Extract from CSS'}
        </button>
        {state === 'extracted' && <p role="status">Extracted — review below, then save.</p>}

        <label className="flex flex-col gap-1">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} className="border bg-transparent px-2 py-1" style={inputStyle} />
        </label>

        <fieldset className="flex flex-col gap-1">
          <legend>Colors</legend>
          {colors.map((row, i) => (
            <div key={i} className="flex gap-1">
              <input
                aria-label={`Color ${i + 1} name`}
                value={row.name}
                onChange={(e) => setColor(i, { name: e.target.value })}
                placeholder="accent"
                className="w-28 border bg-transparent px-2 py-1"
                style={inputStyle}
              />
              <input
                aria-label={`Color ${i + 1} value`}
                value={row.value}
                onChange={(e) => setColor(i, { value: e.target.value })}
                placeholder="#1f5f4a"
                className="flex-1 border bg-transparent px-2 py-1"
                style={inputStyle}
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => setColors((prev) => [...prev, { name: '', value: '' }])}
            className="self-start text-xs hover:underline"
            style={{ color: 'var(--od-muted)' }}
          >
            + add color
          </button>
        </fieldset>

        <label className="flex flex-col gap-1">
          Heading font
          <input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="Fraunces" className="border bg-transparent px-2 py-1" style={inputStyle} />
        </label>
        <label className="flex flex-col gap-1">
          Body font
          <input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Source Serif 4" className="border bg-transparent px-2 py-1" style={inputStyle} />
        </label>
        <label className="flex flex-col gap-1">
          Rules
          <textarea value={rules} onChange={(e) => setRules(e.target.value)} rows={3} placeholder="Sharp corners. No gradients." className="resize-none border bg-transparent px-2 py-1" style={inputStyle} />
        </label>

        <button
          type="submit"
          disabled={state === 'saving' || state === 'loading'}
          className="px-3 py-2 font-semibold text-black disabled:opacity-40"
          style={{ background: 'var(--od-accent)' }}
        >
          {state === 'saving' ? 'Saving…' : 'Save design system'}
        </button>
        {state === 'saved' && <p role="status">Saved — next generation will use it.</p>}
        {state === 'error' && (
          <p role="alert" className="text-red-400">
            Failed — check the core service.
          </p>
        )}
      </form>
    </details>
  );
}
