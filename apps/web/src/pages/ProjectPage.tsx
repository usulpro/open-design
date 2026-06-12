import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Artifact, ChatMessage, GenerateEvent, Project, TweakParam } from '@open-design/shared';
import { asElementSelection, type ElementSelection } from '../lib/canvasBridge';
import CanvasPanel from '../components/CanvasPanel';
import ChatPanel from '../components/ChatPanel';
import CompareView from '../components/CompareView';
import DesignSystemPanel from '../components/DesignSystemPanel';
import ExportMenu from '../components/ExportMenu';
import TweaksBar from '../components/TweaksBar';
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
  const [tweaks, setTweaks] = useState<TweakParam[] | null>(null);
  const [tweakValues, setTweakValues] = useState<Record<string, string>>({});
  const [quiz, setQuiz] = useState<{ prompt: string; questions: string[] } | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastPromptRef = useRef('');

  /** Switch the canvas to an artifact, syncing the tweaks panel with its schema. */
  const showArtifact = useCallback((artifact: Pick<Artifact, 'id' | 'html' | 'tweaks'>) => {
    setCurrentHtml(artifact.html);
    setCurrentArtifactId(artifact.id);
    setTweaks(artifact.tweaks ?? null);
    setTweakValues(Object.fromEntries((artifact.tweaks ?? []).map((t) => [t.name, t.value])));
  }, []);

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
          showArtifact(await api.getArtifact(projectId, latest.id));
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
      case 'quiz':
        setQuiz({ prompt: lastPromptRef.current, questions: event.questions });
        setStatus(null);
        break;
      case 'done':
        setMessages((prev) => [...prev, event.message]);
        setArtifacts((prev) => [...prev, event.artifact]);
        showArtifact(event.artifact);
        setStatus(null);
        break;
      case 'error':
        setError(event.error);
        setStatus(null);
        break;
    }
  }, []);

  async function runGeneration(
    prompt: string,
    opts: {
      target?: ElementSelection;
      answers?: Array<{ question: string; answer: string }>;
      optimisticContent: string;
    },
  ) {
    if (!projectId || busy) return;
    setBusy(true);
    setError(null);
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      projectId,
      role: 'user',
      content: opts.optimisticContent,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    abortRef.current = new AbortController();
    try {
      await generate(projectId, prompt, onEvent, {
        signal: abortRef.current.signal,
        target: opts.target,
        answers: opts.answers,
      });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  async function onSend(prompt: string) {
    lastPromptRef.current = prompt;
    const target = selection ?? undefined;
    setSelection(null);
    setCommentMode(false);
    await runGeneration(prompt, {
      target,
      optimisticContent: target ? `📍 ${target.selector}: ${prompt}` : prompt,
    });
  }

  async function onAnswerQuiz(answers: Array<{ question: string; answer: string }>) {
    if (!quiz) return;
    const { prompt } = quiz;
    setQuiz(null);
    await runGeneration(prompt, {
      answers,
      optimisticContent: answers.map((a) => `${a.question} → ${a.answer}`).join('\n'),
    });
  }

  async function showRevision(artifactId: string) {
    if (!projectId) return;
    showArtifact(await api.getArtifact(projectId, artifactId));
  }

  async function onMakeTweakable() {
    if (!projectId || !currentArtifactId || busy) return;
    setBusy(true);
    setStatus('Parameterizing the design…');
    try {
      const artifact = await api.makeTweakable(projectId, currentArtifactId);
      setArtifacts((prev) => [...prev, artifact]);
      showArtifact(artifact);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  async function onApplyTweaks() {
    if (!projectId || !currentArtifactId || busy) return;
    setBusy(true);
    try {
      const artifact = await api.applyTweaks(projectId, currentArtifactId, tweakValues);
      setArtifacts((prev) => [...prev, artifact]);
      showArtifact(artifact);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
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
          {artifacts.length >= 2 && (
            <button
              type="button"
              onClick={() => setCompareMode((m) => !m)}
              aria-pressed={compareMode}
              className="border px-3 py-1 text-sm"
              style={{
                borderColor: 'var(--od-border)',
                background: compareMode ? 'var(--od-accent)' : 'transparent',
                color: compareMode ? '#000' : 'inherit',
              }}
            >
              Compare
            </button>
          )}
          {currentArtifactId && !tweaks && (
            <button
              type="button"
              onClick={onMakeTweakable}
              disabled={busy}
              className="border px-3 py-1 text-sm disabled:opacity-40"
              style={{ borderColor: 'var(--od-border)' }}
            >
              Make tweakable
            </button>
          )}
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
          quiz={quiz?.questions ?? null}
          onAnswerQuiz={onAnswerQuiz}
        />
        {compareMode ? (
          <CompareView projectId={projectId} artifacts={artifacts} />
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            {tweaks && tweaks.length > 0 && (
              <TweaksBar
                tweaks={tweaks}
                values={tweakValues}
                busy={busy}
                onChange={(name, value) => setTweakValues((prev) => ({ ...prev, [name]: value }))}
                onApply={onApplyTweaks}
              />
            )}
            <CanvasPanel html={currentHtml} busy={busy} commentMode={commentMode} cssVars={tweakValues} />
          </div>
        )}
      </div>
    </div>
  );
}
