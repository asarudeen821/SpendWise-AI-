import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { cn } from '@/lib/utils';
import { insertDigits, removeDigit, typedText } from './otpRules';

export interface OtpInputHandle {
  /** Focus a box; defaults to the first empty one. */
  focus: (index?: number) => void;
}

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called once when the last box is filled. */
  onComplete?: (value: string) => void;
  length?: number;
  invalid?: boolean;
  readOnly?: boolean;
  /** id of the visible label for the group. */
  labelledBy: string;
  describedBy?: string;
  onBlur?: () => void;
}

/**
 * One box per digit, one value. Typing advances, Backspace goes back,
 * arrows move, and a pasted or autofilled code fills every box.
 */
export const OtpInput = forwardRef<OtpInputHandle, OtpInputProps>(
  (
    {
      value,
      onChange,
      onComplete,
      length = 6,
      invalid = false,
      readOnly = false,
      labelledBy,
      describedBy,
      onBlur,
    },
    ref,
  ) => {
    const boxes = useRef<(HTMLInputElement | null)[]>([]);
    // Latest value for event handlers. Focus moves to the next box before React
    // re-renders, so that box's handlers must not read the stale `value` prop.
    const latest = useRef(value);
    useLayoutEffect(() => {
      latest.current = value;
    }, [value]);

    const focusBox = (index: number) => {
      const box = boxes.current[Math.max(0, Math.min(index, length - 1))];
      box?.focus();
      box?.select();
    };

    useImperativeHandle(ref, () => ({
      focus: (index) => focusBox(index ?? Math.min(latest.current.length, length - 1)),
    }));

    const apply = (next: string, focus: number) => {
      const previous = latest.current;
      latest.current = next;
      if (next !== previous) onChange(next);
      focusBox(focus);
      if (next.length === length && next !== previous) onComplete?.(next);
    };

    const handleChange = (index: number) => (event: ChangeEvent<HTMLInputElement>) => {
      const current = latest.current;
      const typed = typedText(event.target.value, current[index] ?? '');
      const change = insertDigits(current, index, typed, length);
      apply(change.value, change.focus);
    };

    const handleKeyDown = (index: number) => (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Backspace') {
        event.preventDefault();
        if (readOnly) return;
        const change = removeDigit(latest.current, index);
        apply(change.value, change.focus);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        focusBox(index - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        focusBox(Math.min(index + 1, latest.current.length));
      }
    };

    const handlePaste = (index: number) => (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      if (readOnly) return;
      const change = insertDigits(
        latest.current,
        index,
        event.clipboardData.getData('text'),
        length,
      );
      apply(change.value, change.focus);
    };

    // No gaps: clicking an empty box further right jumps to the first empty one
    const handleFocus = (index: number) => () => {
      const filled = latest.current.length;
      if (index > filled) focusBox(filled);
      else boxes.current[index]?.select();
    };

    return (
      <div role="group" aria-labelledby={labelledBy} className="grid grid-cols-6 gap-2 sm:gap-2.5">
        {Array.from({ length }, (_, index) => (
          <input
            key={index}
            ref={(el) => {
              boxes.current[index] = el;
            }}
            value={value[index] ?? ''}
            onChange={handleChange(index)}
            onKeyDown={handleKeyDown(index)}
            onPaste={handlePaste(index)}
            onFocus={handleFocus(index)}
            onBlur={onBlur}
            readOnly={readOnly}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(
              'h-12 w-full min-w-0 rounded-control border bg-card text-center text-xl font-semibold text-foreground sm:h-14',
              'caret-primary outline-none transition-colors',
              'focus:border-2 focus:border-ring focus:ring-2 focus:ring-ring/20',
              invalid ? 'border-danger text-danger' : 'border-input',
            )}
          />
        ))}
      </div>
    );
  },
);
OtpInput.displayName = 'OtpInput';
