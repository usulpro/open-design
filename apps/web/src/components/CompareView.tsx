import { useEffect, useState } from 'react';
import type { Artifact } from '@open-design/shared';
import { api } from '../lib/api';

interface Props {
  projectId: string;
  /** Revision metadata list (html not loaded); newest last. */
  artifacts: Artifact[];
}

/** Side-by-side revision compare: two sandboxed iframes with revision pickers. */
export default function CompareView({ projectId, artifacts }: Props) {
  const [leftId, setLeftId] = useState(artifacts.at(-2)?.id ?? artifacts[0]?.id ?? '');
  const [rightId, setRightId] = useState(artifacts.at(-1)?.id ?? '');
  const [htmls, setHtmls] = useState<Record<string, string>>({});

  useEffect(() => {
    for (const id of [leftId, rightId]) {
      if (id && htmls[id] === undefined) {
        api
          .getArtifact(projectId, id)
          .then((a) => setHtmls((prev) => ({ ...prev, [id]: a.html })))
          .catch(() => setHtmls((prev) => ({ ...prev, [id]: '<!DOCTYPE html><p>Failed to load revision</p>' })));
      }
    }
  }, [leftId, rightId, projectId, htmls]);

  const pane = (side: 'left' | 'right', id: string, setId: (v: string) => void) => (
    <div className="flex min-w-0 flex-1 flex-col border-r last:border-r-0" style={{ borderColor: 'var(--od-border)' }}>
      <select
        aria-label={`Compare ${side}`}
        value={id}
        onChange={(e) => setId(e.target.value)}
        className="border-b bg-transparent px-2 py-1 text-sm"
        style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)', color: 'var(--od-text)' }}
      >
        {artifacts.map((a) => (
          <option key={a.id} value={a.id} style={{ color: '#000' }}>
            {a.id} — {a.title}
          </option>
        ))}
      </select>
      {htmls[id] !== undefined ? (
        <iframe
          title={`Revision ${id} (${side})`}
          sandbox="allow-scripts"
          srcDoc={htmls[id]}
          className="h-full w-full border-0 bg-white"
          data-testid={`compare-${side}`}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm" style={{ color: 'var(--od-muted)' }}>
          Loading…
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1" data-testid="compare-view">
      {pane('left', leftId, setLeftId)}
      {pane('right', rightId, setRightId)}
    </div>
  );
}
