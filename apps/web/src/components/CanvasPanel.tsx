interface Props {
  html: string | null;
  busy: boolean;
}

/**
 * The canvas: artifacts render in a sandboxed iframe via srcdoc (ADR-005).
 * `allow-scripts` without `allow-same-origin` keeps artifact JS fully isolated
 * from the host app.
 */
export default function CanvasPanel({ html, busy }: Props) {
  return (
    <section aria-label="Canvas" className="relative min-w-0 flex-1 bg-white">
      {html ? (
        <iframe
          title="Design preview"
          sandbox="allow-scripts"
          srcDoc={html}
          className="h-full w-full border-0"
          data-testid="design-canvas"
        />
      ) : (
        <div
          className="flex h-full items-center justify-center text-sm"
          style={{ background: 'var(--od-bg)', color: 'var(--od-muted)' }}
        >
          {busy ? 'Generating your first design…' : 'The canvas is empty. Send a prompt to generate a design.'}
        </div>
      )}
    </section>
  );
}
