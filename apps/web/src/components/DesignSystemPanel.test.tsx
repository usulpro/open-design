import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DesignSystemPanel from './DesignSystemPanel';

function mockFetch(existing: unknown) {
  const put = vi.fn(async (url: string, init?: RequestInit) => new Response(init?.body ?? '{}', { status: 200 }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify(existing), { status: 200 });
      return put(url, init);
    }),
  );
  return put;
}

describe('DesignSystemPanel', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('loads an existing manifest into the form', async () => {
    mockFetch({
      id: 'ds1',
      name: 'Acme',
      colors: { accent: '#0a2540' },
      typography: { heading: 'Fraunces', body: 'Lora' },
      rules: 'No gradients.',
      createdAt: '',
    });
    render(<DesignSystemPanel projectId="p1" />);

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Acme'));
    expect(screen.getByLabelText('Color 1 value')).toHaveValue('#0a2540');
    expect(screen.getByLabelText('Heading font')).toHaveValue('Fraunces');
  });

  it('fills the form from pasted CSS via the extract endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') return new Response('null', { status: 200 });
        expect(String(url)).toContain('/design-system/extract');
        expect(JSON.parse(String(init?.body)).source).toContain('#123456');
        return new Response(
          JSON.stringify({
            id: 'ds1',
            name: 'Extracted design system (mock)',
            colors: { accent: '#123456' },
            typography: { heading: 'Jost', body: 'Georgia' },
            rules: 'lifted',
            createdAt: '',
          }),
          { status: 200 },
        );
      }),
    );
    render(<DesignSystemPanel projectId="p1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Extract from CSS' })).toBeInTheDocument());

    await userEvent.type(screen.getByLabelText('Paste CSS or tokens'), 'h1 {{ color: #123456; }');
    await userEvent.click(screen.getByRole('button', { name: 'Extract from CSS' }));

    expect(await screen.findByRole('status')).toHaveTextContent(/Extracted/);
    expect(screen.getByLabelText('Color 1 value')).toHaveValue('#123456');
    expect(screen.getByLabelText('Heading font')).toHaveValue('Jost');
  });

  it('saves the edited manifest via PUT', async () => {
    const put = mockFetch(null);
    render(<DesignSystemPanel projectId="p1" />);
    await waitFor(() => expect(screen.getByLabelText('Name')).not.toBeDisabled());

    await userEvent.type(screen.getByLabelText('Name'), 'Fresh');
    await userEvent.type(screen.getByLabelText('Color 1 value'), '#ff0000');
    await userEvent.type(screen.getByLabelText('Heading font'), 'Space Grotesk');
    await userEvent.type(screen.getByLabelText('Body font'), 'IBM Plex Sans');
    await userEvent.click(screen.getByRole('button', { name: 'Save design system' }));

    expect(await screen.findByRole('status')).toHaveTextContent(/Saved/);
    const body = JSON.parse(String(put.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      name: 'Fresh',
      colors: { accent: '#ff0000' },
      typography: { heading: 'Space Grotesk', body: 'IBM Plex Sans' },
    });
  });
});
