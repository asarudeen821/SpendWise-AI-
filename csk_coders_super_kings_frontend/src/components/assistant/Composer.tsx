import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const MAX_LINES = 6;
const LINE_PX = 22;
/** The API's limit. */
const MAX_CHARS = 500;
/** Show "N characters left" from here on. */
const WARN_LEFT = 50;

interface ComposerProps {
  busy: boolean;
  onAsk: (question: string) => void;
  onStop: () => void;
}

/** Question box. Enter asks, Shift+Enter starts a new line. */
export function Composer({ busy, onAsk, onStop }: ComposerProps) {
  const [value, setValue] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  const canAsk = value.trim().length > 0 && !busy;
  const left = MAX_CHARS - value.length;

  // Grow with the text, up to six lines, then scroll
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_LINES * LINE_PX + 26)}px`;
  }, [value]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canAsk) return;
    onAsk(value);
    setValue('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };

  return (
    <form
      onSubmit={submit}
      className="sticky bottom-0 border-t border-border bg-background/95 px-4 pt-3 pb-4 backdrop-blur sm:px-6"
    >
      <div className="mx-auto w-full max-w-[1120px]">
        <div className="flex items-end gap-3">
          <label htmlFor={`${noteId}-q`} className="sr-only">
            Ask SpendWise a question
          </label>
          <Textarea
            id={`${noteId}-q`}
            ref={box}
            rows={1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Ask about your apps, people, renewals or savings..."
            aria-describedby={noteId}
            aria-keyshortcuts="Alt+Space"
            data-ask-box=""
            maxLength={MAX_CHARS}
            className="min-h-12 px-4 py-3 text-[15px] sm:text-[15px]"
          />
          {busy ? (
            <Button
              type="button"
              variant="outline"
              onClick={onStop}
              aria-label="Stop answering"
              className="size-12 shrink-0 px-0"
            >
              <Square aria-hidden="true" />
            </Button>
          ) : null}
          <Button type="submit" disabled={!canAsk} className="h-12 shrink-0 px-6 text-[15px]">
            Ask
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <p id={noteId} className="text-[13px] text-muted-foreground">
            SpendWise can make mistakes; check important numbers on the linked page. It never
            changes anything without your approval.
          </p>
          {left < WARN_LEFT ? (
            <p
              aria-live="polite"
              className="text-[13px] font-medium text-muted-foreground tabular-nums"
            >
              {left === 1 ? '1 character left' : `${left} characters left`}
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
