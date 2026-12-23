import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberInput } from '../../src/ui/components/ui/TextInput';
import { SliderControl } from '../../src/ui/components/ui/Controls';
import { editDimensions } from '../../src/ui/components/ui/dimensionInputs';

afterEach(cleanup);

describe('Numeric editing', () => {
  it('commits a complete dimension once, then clamps to bounds', () => {
    const commit = vi.fn();
    render(<NumberInput label="Width" value={1920} min={64} max={7680} onValueCommit={commit} />);
    const input = screen.getByRole('spinbutton') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '1' } });
    expect(input.value).toBe('1');
    fireEvent.change(input, { target: { value: '1080' } });
    expect(commit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(commit).toHaveBeenCalledExactlyOnceWith(1080);
    input.focus();
    fireEvent.change(input, { target: { value: '10000' } });
    fireEvent.blur(input);
    expect(commit).toHaveBeenLastCalledWith(7680);
  });

  it('discards empty and canceled input', () => {
    const commit = vi.fn();
    render(<NumberInput label="Width" value={1920} min={64} max={7680} onValueCommit={commit} />);
    const input = screen.getByRole('spinbutton') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('1920');
    input.focus();
    fireEvent.change(input, { target: { value: '320' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('1920');
    expect(commit).not.toHaveBeenCalled();
  });

  it('allows negative and fractional slider values without dispatching intermediate edits', () => {
    const commit = vi.fn();
    render(<SliderControl label="Rotation" value={0} min={-180} max={180} step={0.1} onChange={commit} />);
    const input = screen.getByLabelText('Rotation numeric value');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: '-2.5' } });
    expect(commit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(commit).toHaveBeenCalledExactlyOnceWith(-2.5, false);
  });
});

describe('Aspect-locked dimensions', () => {
  it('limits the edited dimension when its companion reaches a bound', () => {
    expect(editDimensions({ width: 1080, height: 1920 }, 'width', 7680, 9 / 16, 64, 7680, 4320))
      .toEqual({ width: 2430, height: 4320 });
    expect(editDimensions({ width: 1920, height: 1080 }, 'height', 64, 16 / 9, 64, 7680, 4320))
      .toEqual({ width: 114, height: 64 });
    expect(editDimensions({ width: 1920, height: 1080 }, 'width', 64, 16 / 9, 64, 7680, 4320))
      .toEqual({ width: 114, height: 64 });
    expect(editDimensions({ width: 1920, height: 1080 }, 'height', 720.2, null, 64, 7680, 4320))
      .toEqual({ width: 1920, height: 720 });
  });
});
