interface Props {
  projectId: string;
  artifactId: string;
}

const FORMATS = [
  { path: 'html', label: 'Standalone HTML' },
  { path: 'pdf', label: 'PDF' },
  { path: 'source', label: 'React source (zip)' },
  { path: 'handoff', label: 'Handoff bundle (Claude Code)' },
] as const;

/** Export the current revision — ADR-009 surface: HTML, PDF, source zip. */
export default function ExportMenu({ projectId, artifactId }: Props) {
  return (
    <details className="relative">
      <summary
        className="cursor-pointer list-none border px-3 py-1 text-sm select-none focus-visible:ring-2"
        style={{ borderColor: 'var(--od-border)' }}
      >
        Export ▾
      </summary>
      <nav
        aria-label="Export formats"
        className="absolute right-0 z-10 mt-1 flex w-48 flex-col border"
        style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)' }}
      >
        {FORMATS.map(({ path, label }) => (
          <a
            key={path}
            href={`/api/projects/${projectId}/artifacts/${artifactId}/export/${path}`}
            download
            className="px-3 py-2 text-sm hover:underline"
          >
            {label}
          </a>
        ))}
      </nav>
    </details>
  );
}
