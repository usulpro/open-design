import { useEffect, useRef } from 'react';
import { injectBridge } from '../lib/canvasBridge';

interface Props {
  html: string | null;
  busy: boolean;
  /** Comment mode: clicks in the canvas select elements instead of interacting. */
  commentMode?: boolean;
}

/**
 * The canvas: artifacts render in a sandboxed iframe via srcdoc (ADR-005).
 * `allow-scripts` without `allow-same-origin` keeps artifact JS fully isolated
 * from the host app; the preview-only bridge talks via postMessage.
 */
export default function CanvasPanel({ html, busy, commentMode = false }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  const sendMode = (enabled: boolean) => {
    frameRef.current?.contentWindow?.postMessage({ type: 'od-comment-mode', enabled }, '*');
  };

  // Re-announce the mode on every change AND on iframe reloads (srcdoc swaps).
  useEffect(() => {
    sendMode(commentMode);
  }, [commentMode, html]);

  return (
    <section aria-label="Canvas" className="relative min-w-0 flex-1 bg-white">
      {html ? (
        <iframe
          ref={frameRef}
          title="Design preview"
          sandbox="allow-scripts"
          srcDoc={injectBridge(html)}
          onLoad={() => sendMode(commentMode)}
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
