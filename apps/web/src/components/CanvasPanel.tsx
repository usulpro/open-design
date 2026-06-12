import { useEffect, useRef } from 'react';
import { injectBridge } from '../lib/canvasBridge';

interface Props {
  html: string | null;
  busy: boolean;
  /** Comment mode: clicks in the canvas select elements instead of interacting. */
  commentMode?: boolean;
  /** Live tweak values — patched into the iframe as CSS variables (no regeneration). */
  cssVars?: Record<string, string>;
}

/**
 * The canvas: artifacts render in a sandboxed iframe via srcdoc (ADR-005).
 * `allow-scripts` without `allow-same-origin` keeps artifact JS fully isolated
 * from the host app; the preview-only bridge talks via postMessage.
 */
export default function CanvasPanel({ html, busy, commentMode = false, cssVars }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  const sendMode = (enabled: boolean) => {
    frameRef.current?.contentWindow?.postMessage({ type: 'od-comment-mode', enabled }, '*');
  };
  const sendVars = (vars?: Record<string, string>) => {
    if (vars && Object.keys(vars).length) {
      frameRef.current?.contentWindow?.postMessage({ type: 'od-set-vars', vars }, '*');
    }
  };

  // Re-announce mode/vars on every change AND on iframe reloads (srcdoc swaps).
  useEffect(() => {
    sendMode(commentMode);
  }, [commentMode, html]);
  useEffect(() => {
    sendVars(cssVars);
  }, [cssVars, html]);

  return (
    <section aria-label="Canvas" className="relative min-w-0 flex-1 bg-white">
      {html ? (
        <iframe
          ref={frameRef}
          title="Design preview"
          sandbox="allow-scripts"
          srcDoc={injectBridge(html)}
          onLoad={() => {
            sendMode(commentMode);
            sendVars(cssVars);
          }}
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
