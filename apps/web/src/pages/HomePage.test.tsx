import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@open-design/shared';
import HomePage from './HomePage';

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'abc123def456',
  name: 'Bakery landing',
  createdAt: '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  ...overrides,
});

function mockFetch(routes: Record<string, (init?: RequestInit) => unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      const handler = routes[key];
      if (!handler) throw new Error(`Unexpected fetch: ${key}`);
      return new Response(JSON.stringify(handler(init)), { status: init?.method === 'POST' ? 201 : 200 });
    }),
  );
}

function renderHome() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/p/:projectId" element={<p>workspace</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('HomePage', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('lists projects from the API', async () => {
    mockFetch({ 'GET /api/projects': () => [project()] });
    renderHome();
    expect(await screen.findByText('Bakery landing')).toBeInTheDocument();
  });

  it('shows an empty state when there are no projects', async () => {
    mockFetch({ 'GET /api/projects': () => [] });
    renderHome();
    expect(await screen.findByText(/No projects yet/)).toBeInTheDocument();
  });

  it('creates a project and navigates to its workspace', async () => {
    mockFetch({
      'GET /api/projects': () => [],
      'POST /api/projects': () => project({ id: 'newproj00001', name: 'My site' }),
    });
    renderHome();

    await userEvent.type(screen.getByLabelText('New project name'), 'My site');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));

    await waitFor(() => expect(screen.getByText('workspace')).toBeInTheDocument());
  });
});
