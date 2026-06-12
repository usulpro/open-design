import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TweaksBar from './TweaksBar';

const TWEAKS = [
  { name: '--tweak-accent', label: 'Accent color', type: 'color' as const, value: '#1f5f4a' },
  { name: '--tweak-section-gap', label: 'Section spacing', type: 'range' as const, value: '1.5rem', min: 0.5, max: 4, step: 0.25, unit: 'rem' },
];

describe('TweaksBar', () => {
  it('renders a control per tweak and reports changes with units', () => {
    const onChange = vi.fn();
    render(<TweaksBar tweaks={TWEAKS} values={{}} busy={false} onChange={onChange} onApply={() => {}} />);

    const color = screen.getByLabelText('Accent color');
    expect(color).toHaveAttribute('type', 'color');
    fireEvent.change(color, { target: { value: '#ff0000' } });
    expect(onChange).toHaveBeenCalledWith('--tweak-accent', '#ff0000');

    const range = screen.getByLabelText('Section spacing');
    fireEvent.change(range, { target: { value: '2.5' } });
    expect(onChange).toHaveBeenCalledWith('--tweak-section-gap', '2.5rem');
  });

  it('applies on demand and disables while busy', () => {
    const onApply = vi.fn();
    const { rerender } = render(<TweaksBar tweaks={TWEAKS} values={{}} busy={false} onChange={() => {}} onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply tweaks' }));
    expect(onApply).toHaveBeenCalled();

    rerender(<TweaksBar tweaks={TWEAKS} values={{}} busy={true} onChange={() => {}} onApply={onApply} />);
    expect(screen.getByRole('button', { name: 'Apply tweaks' })).toBeDisabled();
  });
});
