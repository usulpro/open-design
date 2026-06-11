import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { Artifact, ChatMessage, DesignSystem, Project } from '@open-design/shared';

/**
 * Filesystem storage (ADR-006). Layout:
 *   <dataDir>/projects/<projectId>/
 *     project.json, messages.json, design-system.json
 *     artifacts/rev-0001.html, artifacts/rev-0001.json
 *     screenshots/rev-0001-desktop.png, ...
 */
export class ProjectStore {
  constructor(private dataDir: string) {}

  private projectsRoot() {
    return path.join(this.dataDir, 'projects');
  }

  projectDir(projectId: string) {
    // nanoid ids never contain path separators; guard anyway.
    if (!/^[A-Za-z0-9_-]+$/.test(projectId)) throw new Error(`Invalid project id: ${projectId}`);
    return path.join(this.projectsRoot(), projectId);
  }

  async listProjects(): Promise<Project[]> {
    let entries: string[];
    try {
      entries = await fs.readdir(this.projectsRoot());
    } catch {
      return [];
    }
    const projects: Project[] = [];
    for (const id of entries) {
      const project = await this.getProject(id);
      if (project) projects.push(project);
    }
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createProject(name: string): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = { id: nanoid(12), name, createdAt: now, updatedAt: now };
    const dir = this.projectDir(project.id);
    await fs.mkdir(path.join(dir, 'artifacts'), { recursive: true });
    await fs.mkdir(path.join(dir, 'screenshots'), { recursive: true });
    await this.writeJson(path.join(dir, 'project.json'), project);
    await this.writeJson(path.join(dir, 'messages.json'), []);
    return project;
  }

  async getProject(projectId: string): Promise<Project | null> {
    return this.readJson<Project>(path.join(this.projectDir(projectId), 'project.json'));
  }

  async touchProject(projectId: string): Promise<void> {
    const project = await this.getProject(projectId);
    if (!project) return;
    project.updatedAt = new Date().toISOString();
    await this.writeJson(path.join(this.projectDir(projectId), 'project.json'), project);
  }

  async deleteProject(projectId: string): Promise<void> {
    await fs.rm(this.projectDir(projectId), { recursive: true, force: true });
  }

  async getMessages(projectId: string): Promise<ChatMessage[]> {
    return (await this.readJson<ChatMessage[]>(path.join(this.projectDir(projectId), 'messages.json'))) ?? [];
  }

  async appendMessage(projectId: string, message: Omit<ChatMessage, 'id' | 'createdAt' | 'projectId'>): Promise<ChatMessage> {
    const messages = await this.getMessages(projectId);
    const full: ChatMessage = {
      ...message,
      id: nanoid(10),
      projectId,
      createdAt: new Date().toISOString(),
    };
    messages.push(full);
    await this.writeJson(path.join(this.projectDir(projectId), 'messages.json'), messages);
    await this.touchProject(projectId);
    return full;
  }

  async listArtifacts(projectId: string): Promise<Artifact[]> {
    const dir = path.join(this.projectDir(projectId), 'artifacts');
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return [];
    }
    const artifacts: Artifact[] = [];
    for (const entry of entries.filter((e) => e.endsWith('.json')).sort()) {
      const meta = await this.readJson<Artifact>(path.join(dir, entry));
      if (meta) artifacts.push(meta);
    }
    return artifacts;
  }

  async getArtifact(projectId: string, artifactId: string): Promise<Artifact | null> {
    const artifacts = await this.listArtifacts(projectId);
    return artifacts.find((a) => a.id === artifactId) ?? null;
  }

  /** Latest revision, with HTML loaded. */
  async getLatestArtifact(projectId: string): Promise<Artifact | null> {
    const artifacts = await this.listArtifacts(projectId);
    return artifacts.at(-1) ?? null;
  }

  async saveArtifact(
    projectId: string,
    data: {
      html: string;
      title: string;
      iterations: Artifact['iterations'];
      source: Artifact['source'];
      tweaks?: Artifact['tweaks'];
    },
  ): Promise<Artifact> {
    const existing = await this.listArtifacts(projectId);
    const revision = (existing.at(-1)?.revision ?? 0) + 1;
    const rev = `rev-${String(revision).padStart(4, '0')}`;
    const artifact: Artifact = {
      id: rev,
      projectId,
      revision,
      html: data.html,
      source: data.source,
      title: data.title,
      createdAt: new Date().toISOString(),
      iterations: data.iterations,
      tweaks: data.tweaks,
    };
    const dir = path.join(this.projectDir(projectId), 'artifacts');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${rev}.html`), data.html, 'utf8');
    await this.writeJson(path.join(dir, `${rev}.json`), artifact);
    await this.touchProject(projectId);
    return artifact;
  }

  async saveScreenshot(projectId: string, name: string, png: Buffer): Promise<string> {
    const dir = path.join(this.projectDir(projectId), 'screenshots');
    await fs.mkdir(dir, { recursive: true });
    const rel = path.join('screenshots', name);
    await fs.writeFile(path.join(this.projectDir(projectId), rel), png);
    return rel;
  }

  async readScreenshot(projectId: string, name: string): Promise<Buffer | null> {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
    try {
      return await fs.readFile(path.join(this.projectDir(projectId), 'screenshots', name));
    } catch {
      return null;
    }
  }

  async getDesignSystem(projectId: string): Promise<DesignSystem | null> {
    return this.readJson<DesignSystem>(path.join(this.projectDir(projectId), 'design-system.json'));
  }

  async saveDesignSystem(projectId: string, ds: Omit<DesignSystem, 'id' | 'createdAt'>): Promise<DesignSystem> {
    const existing = await this.getDesignSystem(projectId);
    const full: DesignSystem = {
      ...ds,
      id: existing?.id ?? nanoid(10),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await this.writeJson(path.join(this.projectDir(projectId), 'design-system.json'), full);
    // Mark the project so lists can offer it as a copy source (reuse across projects).
    const project = await this.getProject(projectId);
    if (project && project.designSystemId !== full.id) {
      project.designSystemId = full.id;
      project.updatedAt = new Date().toISOString();
      await this.writeJson(path.join(this.projectDir(projectId), 'project.json'), project);
    }
    return full;
  }

  private async readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8')) as T;
    } catch {
      return null;
    }
  }

  private async writeJson(file: string, value: unknown): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
  }
}
