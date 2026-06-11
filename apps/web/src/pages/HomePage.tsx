import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Project } from '@open-design/shared';
import { api } from '../lib/api';

export default function HomePage() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const withDesignSystem = projects?.filter((p) => p.designSystemId) ?? [];

  useEffect(() => {
    api
      .listProjects()
      .then(setProjects)
      .catch((e: Error) => setError(e.message));
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    try {
      const project = await api.createProject(name.trim() || 'Untitled project', copyFrom || undefined);
      navigate(`/p/${project.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onDelete(id: string) {
    await api.deleteProject(id);
    setProjects((prev) => prev?.filter((p) => p.id !== id) ?? null);
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-4xl tracking-tight" style={{ color: 'var(--od-accent)' }}>
        Open Design
      </h1>
      <p className="mt-2 text-sm" style={{ color: 'var(--od-muted)' }}>
        Describe a design. Watch it generate, render, review and refine itself.
      </p>

      <form onSubmit={onCreate} className="mt-10 flex gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New project name"
          aria-label="New project name"
          className="flex-1 border bg-transparent px-4 py-2 outline-none focus-visible:ring-2"
          style={{ borderColor: 'var(--od-border)' }}
        />
        <button
          type="submit"
          className="px-5 py-2 font-semibold text-black focus-visible:ring-2"
          style={{ background: 'var(--od-accent)' }}
        >
          Create project
        </button>
      </form>

      {withDesignSystem.length > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm" style={{ color: 'var(--od-muted)' }}>
          Copy design system from
          <select
            value={copyFrom}
            onChange={(e) => setCopyFrom(e.target.value)}
            className="border bg-transparent px-2 py-1"
            style={{ borderColor: 'var(--od-border)' }}
          >
            <option value="" style={{ color: '#000' }}>
              — none —
            </option>
            {withDesignSystem.map((p) => (
              <option key={p.id} value={p.id} style={{ color: '#000' }}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && (
        <p role="alert" className="mt-6 text-sm text-red-400">
          {error}
        </p>
      )}

      <ul className="mt-10 divide-y" style={{ borderColor: 'var(--od-border)' }}>
        {projects?.map((project) => (
          <li key={project.id} className="flex items-center justify-between py-3">
            <Link to={`/p/${project.id}`} className="hover:underline">
              {project.name}
            </Link>
            <div className="flex items-center gap-4">
              <span className="text-xs" style={{ color: 'var(--od-muted)' }}>
                {new Date(project.updatedAt).toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => onDelete(project.id)}
                aria-label={`Delete ${project.name}`}
                className="text-xs hover:text-red-400"
                style={{ color: 'var(--od-muted)' }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
        {projects && projects.length === 0 && (
          <li className="py-3 text-sm" style={{ color: 'var(--od-muted)' }}>
            No projects yet — create your first one above.
          </li>
        )}
      </ul>
    </main>
  );
}
