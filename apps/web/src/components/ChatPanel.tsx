import { useState, type FormEvent } from 'react';
import type { ChatMessage } from '@open-design/shared';
import type { ElementSelection } from '../lib/canvasBridge';

interface Props {
  messages: ChatMessage[];
  status: string | null;
  busy: boolean;
  error: string | null;
  onSend: (prompt: string) => void;
  /** Element picked on the canvas in comment mode — shown as a chip above the input. */
  selection?: ElementSelection | null;
  onClearSelection?: () => void;
  /** Pending clarifying-question quiz — rendered as a small form in the thread. */
  quiz?: string[] | null;
  onAnswerQuiz?: (answers: Array<{ question: string; answer: string }>) => void;
}

export default function ChatPanel({
  messages,
  status,
  busy,
  error,
  onSend,
  selection,
  onClearSelection,
  quiz,
  onAnswerQuiz,
}: Props) {
  const [draft, setDraft] = useState('');
  const [quizAnswers, setQuizAnswers] = useState<string[]>([]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const prompt = draft.trim();
    if (!prompt || busy) return;
    setDraft('');
    onSend(prompt);
  }

  return (
    <section
      aria-label="Chat"
      className="flex w-96 shrink-0 flex-col border-r"
      style={{ borderColor: 'var(--od-border)', background: 'var(--od-panel)' }}
    >
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--od-muted)' }}>
            Describe the design you want — a landing page, a dashboard, a pitch deck slide…
          </p>
        )}
        {messages.map((message) => (
          <article key={message.id} data-role={message.role}>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--od-muted)' }}>
              {message.role === 'user' ? 'You' : 'Open Design'}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{message.content}</p>
          </article>
        ))}
        {quiz && quiz.length > 0 && (
          <form
            data-testid="quiz-form"
            className="space-y-2 border p-3"
            style={{ borderColor: 'var(--od-accent)' }}
            onSubmit={(e) => {
              e.preventDefault();
              onAnswerQuiz?.(quiz.map((question, i) => ({ question, answer: quizAnswers[i]?.trim() || '—' })));
              setQuizAnswers([]);
            }}
          >
            {quiz.map((question, i) => (
              <label key={question} className="flex flex-col gap-1 text-sm">
                {question}
                <input
                  value={quizAnswers[i] ?? ''}
                  onChange={(e) =>
                    setQuizAnswers((prev) => {
                      const next = [...prev];
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                  className="border bg-transparent px-2 py-1"
                  style={{ borderColor: 'var(--od-border)' }}
                />
              </label>
            ))}
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1 font-semibold text-black disabled:opacity-40"
              style={{ background: 'var(--od-accent)' }}
            >
              Send answers
            </button>
          </form>
        )}
        {status && (
          <p role="status" className="text-sm italic" style={{ color: 'var(--od-accent)' }}>
            {status}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}
      </div>

      <form onSubmit={submit} className="border-t p-3" style={{ borderColor: 'var(--od-border)' }}>
        {selection && (
          <p
            data-testid="selection-chip"
            className="mb-2 flex items-center justify-between gap-2 border px-2 py-1 text-xs"
            style={{ borderColor: 'var(--od-accent)', color: 'var(--od-accent)' }}
          >
            <span className="truncate">
              📍 {selection.selector}
              {selection.text ? ` — “${selection.text}”` : ''}
            </span>
            <button type="button" onClick={onClearSelection} aria-label="Clear selection" className="hover:underline">
              ✕
            </button>
          </p>
        )}
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit(e);
            }
          }}
          placeholder={busy ? 'Generating…' : 'Describe your design (Enter to send)'}
          aria-label="Design prompt"
          rows={3}
          disabled={busy}
          className="w-full resize-none border bg-transparent p-2 text-sm outline-none focus-visible:ring-2"
          style={{ borderColor: 'var(--od-border)' }}
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="mt-2 w-full px-4 py-2 font-semibold text-black disabled:opacity-40"
          style={{ background: 'var(--od-accent)' }}
        >
          {busy ? 'Working…' : 'Generate'}
        </button>
      </form>
    </section>
  );
}
