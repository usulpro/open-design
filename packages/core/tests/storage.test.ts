import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore } from '../src/storage.js';
import { tempStore } from './helpers.js';

describe('ProjectStore', () => {
  let store: ProjectStore;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ store, cleanup } = await tempStore());
  });
  afterEach(() => cleanup());

  it('creates, lists, reads and deletes projects', async () => {
    const project = await store.createProject('Landing page');
    expect(project.id).toMatch(/^[A-Za-z0-9_-]{12}$/);

    expect(await store.getProject(project.id)).toMatchObject({ name: 'Landing page' });
    expect(await store.listProjects()).toHaveLength(1);

    await store.deleteProject(project.id);
    expect(await store.getProject(project.id)).toBeNull();
    expect(await store.listProjects()).toHaveLength(0);
  });

  it('rejects path-traversal project ids', async () => {
    expect(() => store.projectDir('../escape')).toThrow(/Invalid project id/);
  });

  it('appends and reads chat messages', async () => {
    const project = await store.createProject('Chat');
    await store.appendMessage(project.id, { role: 'user', content: 'make a hero section' });
    await store.appendMessage(project.id, { role: 'assistant', content: 'done', artifactId: 'rev-0001' });

    const messages = await store.getMessages(project.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(messages[1].artifactId).toBe('rev-0001');
  });

  it('saves artifact revisions with increasing revision numbers', async () => {
    const project = await store.createProject('Revisions');
    const source = { 'src/App.tsx': 'export default function App() { return null; }\n' };
    const first = await store.saveArtifact(project.id, { html: '<!DOCTYPE html><p>1</p>', title: 'v1', iterations: [], source });
    const second = await store.saveArtifact(project.id, { html: '<!DOCTYPE html><p>2</p>', title: 'v2', iterations: [], source });

    expect(first.id).toBe('rev-0001');
    expect(second.revision).toBe(2);
    expect(await store.getLatestArtifact(project.id)).toMatchObject({ id: 'rev-0002', html: '<!DOCTYPE html><p>2</p>' });

    const list = await store.listArtifacts(project.id);
    expect(list.map((a) => a.id)).toEqual(['rev-0001', 'rev-0002']);
  });

  it('round-trips screenshots and rejects unsafe names', async () => {
    const project = await store.createProject('Shots');
    await store.saveScreenshot(project.id, 'rev-0001-desktop.png', Buffer.from('png-bytes'));
    expect((await store.readScreenshot(project.id, 'rev-0001-desktop.png'))?.toString()).toBe('png-bytes');
    expect(await store.readScreenshot(project.id, '../project.json')).toBeNull();
  });

  it('round-trips the design system manifest', async () => {
    const project = await store.createProject('DS');
    expect(await store.getDesignSystem(project.id)).toBeNull();

    await store.saveDesignSystem(project.id, {
      name: 'Acme',
      colors: { accent: '#1f5f4a' },
      typography: { heading: 'Fraunces', body: 'Source Serif 4' },
      rules: 'Sharp corners. No gradients.',
    });
    const ds = await store.getDesignSystem(project.id);
    expect(ds?.colors.accent).toBe('#1f5f4a');
  });
});
