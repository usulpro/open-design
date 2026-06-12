import type { Artifact, ChatMessage, DesignSystem, GenerateEvent, Project } from '@open-design/shared';

const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listProjects: () => request<Project[]>('/projects'),
  createProject: (name: string, copyDesignSystemFrom?: string) =>
    request<Project>('/projects', { method: 'POST', body: JSON.stringify({ name, copyDesignSystemFrom }) }),
  getProject: (id: string) => request<Project>(`/projects/${id}`),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/projects/${id}`, { method: 'DELETE' }),
  getMessages: (id: string) => request<ChatMessage[]>(`/projects/${id}/messages`),
  listArtifacts: (id: string) => request<Artifact[]>(`/projects/${id}/artifacts`),
  getArtifact: (id: string, artifactId: string) => request<Artifact>(`/projects/${id}/artifacts/${artifactId}`),
  getDesignSystem: (id: string) => request<DesignSystem | null>(`/projects/${id}/design-system`),
  saveDesignSystem: (id: string, ds: Omit<DesignSystem, 'id' | 'createdAt'>) =>
    request<DesignSystem>(`/projects/${id}/design-system`, { method: 'PUT', body: JSON.stringify(ds) }),
  extractDesignSystem: (id: string, source: string) =>
    request<DesignSystem>(`/projects/${id}/design-system/extract`, { method: 'POST', body: JSON.stringify({ source }) }),
  makeTweakable: (id: string, artifactId: string) =>
    request<Artifact>(`/projects/${id}/artifacts/${artifactId}/tweaks`, { method: 'POST' }),
  applyTweaks: (id: string, artifactId: string, values: Record<string, string>) =>
    request<Artifact>(`/projects/${id}/artifacts/${artifactId}/tweaks/apply`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    }),
};

/**
 * POST + SSE: EventSource can't POST, so we parse the text/event-stream body
 * from fetch ourselves and surface each pipeline GenerateEvent.
 */
export async function generate(
  projectId: string,
  prompt: string,
  onEvent: (event: GenerateEvent) => void,
  options?: {
    signal?: AbortSignal;
    target?: { selector: string; text?: string };
    answers?: Array<{ question: string; answer: string }>;
  },
): Promise<void> {
  const res = await fetch(`${BASE}/projects/${projectId}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, target: options?.target, answers: options?.answers }),
    signal: options?.signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Generate failed: ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // SSE frames are separated by a blank line.
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n');
      if (!data) continue;
      try {
        onEvent(JSON.parse(data) as GenerateEvent);
      } catch {
        // Ignore malformed frames; the stream ends with a `done` or `error` event.
      }
    }
  }
}
