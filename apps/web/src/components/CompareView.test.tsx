import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Artifact } from '@open-design/shared';
import CompareView from './CompareView';

const meta = (id: string, title: string): Artifact => ({
  id,
  projectId: 'p1',
  revision: Number(id.slice(-1)),
  html: '',
  source: {},
  title,
  createdAt: '',
  iterations: [],
});

describe('CompareView', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const id = String(url).split('/').pop();
        return new Response(JSON.stringify({ ...meta(id!, id!), html: `<!DOCTYPE html><h1>content-${id}</h1>` }), {
          status: 200,
        });
      }),
    );
  });

  it('defaults to the two latest revisions and loads both panes', async () => {
    render(<CompareView projectId="p1" artifacts={[meta('rev-0001', 'v1'), meta('rev-0002', 'v2'), meta('rev-0003', 'v3')]} />);

    expect(screen.getByLabelText('Compare left')).toHaveValue('rev-0002');
    expect(screen.getByLabelText('Compare right')).toHaveValue('rev-0003');

    await waitFor(() => {
      expect(screen.getByTestId('compare-left')).toHaveAttribute('srcdoc', expect.stringContaining('content-rev-0002'));
      expect(screen.getByTestId('compare-right')).toHaveAttribute('srcdoc', expect.stringContaining('content-rev-0003'));
    });
    // Sandboxed like the main canvas.
    expect(screen.getByTestId('compare-left')).toHaveAttribute('sandbox', 'allow-scripts');
  });
});
