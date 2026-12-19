import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OtpInput } from './OtpInput';

function Harness({ onComplete }: { onComplete?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <>
      <p id="label">6-digit code</p>
      <OtpInput value={value} onChange={setValue} onComplete={onComplete} labelledBy="label" />
      <output data-testid="value">{value}</output>
    </>
  );
}

const box = (n: number) => screen.getByRole('textbox', { name: `Digit ${n} of 6` });
const value = () => screen.getByTestId('value').textContent;

describe('OtpInput', () => {
  it('is a labelled group of six numeric boxes, with one-time-code autofill on the first', () => {
    render(<Harness />);
    expect(screen.getByRole('group', { name: '6-digit code' })).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(6);
    for (let n = 1; n <= 6; n += 1) {
      expect(box(n)).toHaveAttribute('inputmode', 'numeric');
    }
    expect(box(1)).toHaveAttribute('autocomplete', 'one-time-code');
  });

  it('advances as you type and calls onComplete once on the 6th digit', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(<Harness onComplete={onComplete} />);

    await user.click(box(1));
    await user.keyboard('48291');
    expect(value()).toBe('48291');
    expect(box(6)).toHaveFocus();

    await user.keyboard('3');
    expect(value()).toBe('482913');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('Backspace clears and goes back', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(box(1));
    await user.keyboard('482');
    expect(box(4)).toHaveFocus();

    await user.keyboard('{Backspace}');
    expect(value()).toBe('48');
    expect(box(3)).toHaveFocus();
  });

  it('arrow keys move between boxes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(box(1));
    await user.keyboard('482{ArrowLeft}{ArrowLeft}');
    expect(box(2)).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(box(3)).toHaveFocus();
  });

  it('a pasted code fills every box, ignoring spaces', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(<Harness onComplete={onComplete} />);
    await user.click(box(1));
    await user.paste('482 913');
    expect(value()).toBe('482913');
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('ignores letters', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(box(1));
    await user.keyboard('4a8');
    expect(value()).toBe('48');
  });
});
