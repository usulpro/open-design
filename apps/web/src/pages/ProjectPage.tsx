import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Artifact, ChatMessage, GenerateEvent, Project } from '@open-design/shared';
import { asElementSelection, type ElementSelection } from '../lib/canvasBridge';
import CanvasPanel from '../components/CanvasPanel';
import ChatPanel from '../components/ChatPanel';
import DesignSystemPanel from '../components/DesignSystemPanel';
import ExportMenu from '../components/ExportMenu';
import { api, generate } from '../lib/api';

/** Claude Design's workspace: chat on the left, live canvas on the right. */
export default function ProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [currentHtml, setCurrentHtml] = useState<string | null>(null);
  const [currentArtifactId, setCurrentArtifactId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commentMode, setCommentMode] = useState(false);
  const [selection, setSelection] = useState<ElementSelection | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Element selections arrive from the sandboxed canvas via postMessage.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const selected = asElementSelection(e.data);
      if (selected) setSelection(selected);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([api.getProject(projectId), api.getMessages(projectId), api.listArtifacts(projectId)])
      .then(async ([p, msgs, arts]) => {
        setProject(p);
        setMessages(msgs);
        setArtifacts(arts);
        const latest = arts.at(-1);
        if (latest) {
          const full = await api.getArtifact(projectId, latest.id);
          setCurrentHtml(full.html);
          setCurrentArtifactId(full.id);
        }
      })
      .catch((e: Error) => setError(e.message));
    return () => abortRef.current?.abort();
  }, [projectId]);

  const onEvent = useCallback((event: GenerateEvent) => {
    switch (event.type) {
      case 'status':
        setStatus(event.message);
        break;
      case 'html':
        // Progressive refinement: update the canvas as soon as HTML exists.
        setCurrentHtml(event.html);
        break;
      case 'critique':
        setStatus(
          event.critique.accept
            ? `Reviewer accepted (score ${event.critique.score}/10)`
            : `Reviewer: ${event.critique.score}/10, ${event.critique.issues.length} issue(s) — fixing`,
        );
        break;
      case 'done':
        setMessages((prev) => [...prev, event.message]);
        setArtifacts((prev) => [...prev, event.artifact]);
        setCurrentHtml(event.artifact.html);
        setCurrentArtifactId(event.artifact.id);
        setStatus(null);
        break;
      case 'error':
        setError(event.error);
        setStatus(null);
        break;
    }
  }, []);

  async function onSend(prompt: string) {
    if (!projectId || busy) return;
    setBusy(true);
    setError(null);
    const target = selection ?? undefined;
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      projectId,
      role: 'user',
      content: target ? `📍 ${target.selector}: ${prompt}` : prompt,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setSelection(null);
    setCommentMode(false);
    abortRef.current = new AbortController();
    try {
      await generate(projectId, prompt, onEvent, { signal: abortRef.current.signal, target });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  async function showRevision(artifactId: string) {
    if (!projectId) return;
    const artifact = await api.getArtifact(projectId, artifactId);
    setCurrentHtml(artifact.html);
    setCurrentArtifactId(artifact.id);
  }

  if (!projectId) return null;

  return (
    <div className="flex h-full flex-col">
      <header
        className="flex items-center justify-between border-b px-4 py-2"
        style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)' }}
      >
        <div className="flex items-center gap-3">
          <Link to="/" className="text-sm hover:underline" style={{ color: 'var(--od-muted)' }}>
            ← Projects
          </Link>
          <h1 className="text-base">{project?.name ?? '…'}</h1>
        </div>
        <div className="flex items-center gap-3">
          {currentHtml && (
            <button
              type="button"
              onClick={() => setCommentMode((m) => !m)}
              aria-pressed={commentMode}
              className="border px-3 py-1 text-sm"
              style={{
                borderColor: 'var(--od-border)',
                background: commentMode ? 'var(--od-accent)' : 'transparent',
                color: commentMode ? '#000' : 'inherit',
              }}
            >
              Comment mode
            </button>
          )}
          <DesignSystemPanel projectId={projectId} />
          {currentArtifactId && <ExportMenu projectId={projectId} artifactId={currentArtifactId} />}
          {artifacts.length > 0 && (
            <select
            aria-label="Revision"
            value={currentArtifactId ?? ''}
            onChange={(e) => showRevision(e.target.value)}
            className="border bg-transparent px-2 py-1 text-sm"
            style={{ borderColor: 'var(--od-border)' }}
          >
            {artifacts.map((a) => (
              <option key={a.id} value={a.id} style={{ color: '#000' }}>
                {a.id} — {a.title}
              </option>
            ))}
          </select>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <ChatPanel
          messages={messages}
          status={status}
          busy={busy}
          error={error}
          onSend={onSend}
          selection={selection}
          onClearSelection={() => setSelection(null)}
        />
        <CanvasPanel html={currentHtml} busy={busy} commentMode={commentMode} />
      </div>
    </div>
  );
}
