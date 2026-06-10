import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CanvasPanel from './CanvasPanel';

describe('CanvasPanel', () => {
  it('shows an empty state without HTML', () => {
    render(<CanvasPanel html={null} busy={false} />);
    expect(screen.getByText(/canvas is empty/i)).toBeInTheDocument();
  });

  it('renders artifact HTML in a sandboxed iframe', () => {
    render(<CanvasPanel html="<!DOCTYPE html><p>hi</p>" busy={false} />);
    const iframe = screen.getByTestId('design-canvas');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe).toHaveAttribute('srcdoc', expect.stringContaining('<p>hi</p>'));
  });
});
