import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ExportMenu from './ExportMenu';

describe('ExportMenu', () => {
  it('links every ADR-009 export format for the current revision', () => {
    render(<ExportMenu projectId="proj1" artifactId="rev-0002" />);

    const base = '/api/projects/proj1/artifacts/rev-0002/export';
    expect(screen.getByRole('link', { name: 'Standalone HTML' })).toHaveAttribute('href', `${base}/html`);
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute('href', `${base}/pdf`);
    expect(screen.getByRole('link', { name: 'React source (zip)' })).toHaveAttribute('href', `${base}/source`);
    expect(screen.getByRole('link', { name: 'Handoff bundle (Claude Code)' })).toHaveAttribute('href', `${base}/handoff`);
    // Downloads, not navigation.
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute('download');
  });
});
