import * as PopoverPrimitive from '@radix-ui/react-popover';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/**
 * A calendar for any <Input type="date">. The date box stays exactly as it was (same name,
 * value, form wiring, typing and validation); this only adds a calendar button beside it. Picking
 * a day writes "YYYY-MM-DD" into the box the same way typing does, so forms see an ordinary change.
 */

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (value: string | undefined | null): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
};
const sameDay = (a: Date | null, b: Date | null) => !!a && !!b && toIso(a) === toIso(b);

/** Write a value into the box as if it was typed, so React and form libraries pick it up. */
function setTypedValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** 6 weeks from the Monday on or before the 1st of the month. */
function monthDays(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

interface DateFieldProps {
  /** The <input type="date"> itself, with its ref going to `inputRef`. */
  input: ReactElement;
  inputRef: { current: HTMLInputElement | null };
  disabled?: boolean;
}

export function DateField({ input, inputRef, disabled }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Date | null>(null);
  const [month, setMonth] = useState(() => new Date());
  const [focused, setFocused] = useState(() => new Date());
  const [dir, setDir] = useState<'next' | 'prev'>('next');
  const gridRef = useRef<HTMLDivElement>(null);
  // Read from the date box each time the calendar opens
  const [today, setToday] = useState(() => new Date());
  const [range, setRange] = useState<{ min: Date | null; max: Date | null }>({
    min: null,
    max: null,
  });
  const outOfRange = (d: Date) => (!!range.min && d < range.min) || (!!range.max && d > range.max);

  const onOpenChange = (next: boolean) => {
    if (next) {
      // Start from the date already in the box, or today
      const el = inputRef.current;
      const now = new Date();
      const current = fromIso(el?.value);
      const start = current ?? now;
      setToday(now);
      setRange({ min: fromIso(el?.min), max: fromIso(el?.max) });
      setSelected(current);
      setMonth(new Date(start.getFullYear(), start.getMonth(), 1));
      setFocused(start);
    }
    setOpen(next);
  };

  const go = (target: Date) => {
    const firstOfTarget = new Date(target.getFullYear(), target.getMonth(), 1);
    if (firstOfTarget.getTime() !== month.getTime()) {
      setDir(firstOfTarget > month ? 'next' : 'prev');
      setMonth(firstOfTarget);
    }
    setFocused(target);
  };

  // Keyboard focus follows the highlighted day
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${toIso(focused)}"]`)?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, focused, month]);

  const pick = (d: Date | null) => {
    const el = inputRef.current;
    if (!el) return;
    setTypedValue(el, d ? toIso(d) : '');
    setSelected(d);
    setOpen(false);
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      PageUp: () => addMonths(focused, -1),
      PageDown: () => addMonths(focused, 1),
      Home: () => addDays(focused, -((focused.getDay() + 6) % 7)),
      End: () => addDays(focused, 6 - ((focused.getDay() + 6) % 7)),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    go(move());
  };

  const monthLabel = month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Anchor asChild>
        <div className="sw-date w-full">
          {input}
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              className="sw-date-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open calendar"
              disabled={disabled}
            >
              <CalendarDays className="size-4" aria-hidden="true" />
            </button>
          </PopoverPrimitive.Trigger>
        </div>
      </PopoverPrimitive.Anchor>

      <PopoverContent
        align="end"
        className="w-[316px] max-w-[calc(100vw-2rem)] p-3"
        aria-label="Choose a date"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="flex items-center justify-between gap-2 px-1 pb-2">
          <button
            type="button"
            onClick={() => go(addMonths(focused, -1))}
            aria-label="Previous month"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <p className="font-heading text-sm font-semibold" aria-live="polite">
            {monthLabel}
          </p>
          <button
            type="button"
            onClick={() => go(addMonths(focused, 1))}
            aria-label="Next month"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 px-0.5 pb-1" aria-hidden="true">
          {WEEKDAYS.map((d) => (
            <span
              key={d}
              className="grid h-7 place-items-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {d}
            </span>
          ))}
        </div>

        <div
          key={toIso(month)}
          ref={gridRef}
          data-dir={dir}
          onKeyDown={onGridKey}
          className="sw-cal-grid grid grid-cols-7 gap-1 px-0.5"
        >
          {monthDays(month).map((d) => {
            const iso = toIso(d);
            const isSelected = sameDay(d, selected);
            const disabledDay = outOfRange(d);
            return (
              <button
                key={iso}
                type="button"
                data-date={iso}
                data-outside={d.getMonth() !== month.getMonth()}
                data-today={sameDay(d, today)}
                aria-pressed={isSelected}
                aria-current={sameDay(d, today) ? 'date' : undefined}
                aria-label={d.toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
                tabIndex={sameDay(d, focused) ? 0 : -1}
                disabled={disabledDay}
                onClick={() => pick(d)}
                className={cn(
                  'sw-cal-day focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  disabledDay && 'cursor-not-allowed opacity-35',
                )}
              >
                {d.getDate()}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-border/70 px-1 pt-2.5">
          <button
            type="button"
            onClick={() => pick(null)}
            className="rounded-md px-2 py-1 text-xs font-semibold text-muted-foreground transition hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={outOfRange(today)}
            onClick={() => pick(today)}
            className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary transition hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            Today
          </button>
        </div>
      </PopoverContent>
    </PopoverPrimitive.Root>
  );
}
