import { Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isScreenHref, type AnswerRow, type Feedback } from '@/api/assistant';
import { Button } from '@/components/ui/button';
import type { ChatAnswer } from '@/hooks/useAsk';
import { cn } from '@/lib/utils';
import { ThinkingDots } from './ThinkingDots';

const ANSWER_FAILED = "I couldn't answer that. Try asking in another way.";

interface AnswerCardProps {
  answer: ChatAnswer;
  companySlug: string;
  onRetry: (answerId: string) => void;
  onFeedback: (answerId: string, previous: Feedback, next: Feedback) => void;
}

/** One SpendWise answer: text, a small table, what it's based on, links and "Helpful?". */
export function AnswerCard({ answer, companySlug, onRetry, onFeedback }: AnswerCardProps) {
  return (
    <div className="flex max-w-[780px] items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-1 grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
      >
        <Sparkles className="size-4" />
      </span>

      <article
        aria-label="SpendWise answer"
        className="grid min-w-0 flex-1 gap-4 rounded-card border border-border bg-card p-4 text-[15px] sm:p-5"
      >
        {answer.state === 'failed' ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1">{answer.error ?? ANSWER_FAILED}</p>
            <Button variant="outline" size="sm" onClick={() => onRetry(answer.id)}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            {answer.state === 'thinking' ? <ThinkingDots /> : null}
            {answer.text ? <AnswerText text={answer.text} /> : null}
            {answer.rows.length > 0 ? <AnswerRows rows={answer.rows} /> : null}
            {answer.basis ? (
              <p className="text-[13px] text-muted-foreground">Based on: {answer.basis}</p>
            ) : null}
            {answer.state === 'done' && answer.unverified ? (
              <p className="text-[13px] text-muted-foreground">
                Check these figures on the linked screen.
              </p>
            ) : null}
            {answer.state === 'done' && answer.provider === 'fallback' ? (
              <p className="text-[13px] text-muted-foreground">
                Quick answer from your data. The AI model isn't available right now.
              </p>
            ) : null}
            {answer.state === 'stopped' ? (
              <p className="text-[13px] text-muted-foreground">Stopped.</p>
            ) : null}
            {answer.state === 'done' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SourceLinks answer={answer} companySlug={companySlug} />
                <FeedbackButtons answer={answer} onFeedback={onFeedback} />
              </div>
            ) : null}
          </>
        )}
      </article>
    </div>
  );
}

function AnswerText({ text }: { text: string }) {
  return (
    <div className="grid gap-2">
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i} className="whitespace-pre-line">
          {para}
        </p>
      ))}
    </div>
  );
}

function formatValue(row: AnswerRow): string {
  if (row.valueFormatted) return row.valueFormatted;
  if (typeof row.value === 'string') return row.value;
  return row.value.toLocaleString('en-IN');
}

/** The board's two-column list: label · detail on the left, a bold value on the right. */
function AnswerRows({ rows }: { rows: AnswerRow[] }) {
  return (
    <ul className="divide-y divide-border rounded-control border border-border">
      {rows.map((row, i) => (
        <li
          key={i}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5"
        >
          <span className="min-w-0">
            {row.label}
            {row.detail ? ` · ${row.detail}` : ''}
          </span>
          <span className="font-semibold whitespace-nowrap tabular-nums">{formatValue(row)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Only links to this company's known screens are shown; anything else from the server is dropped. */
function SourceLinks({ answer, companySlug }: { answer: ChatAnswer; companySlug: string }) {
  const links = answer.sources.filter((s) => isScreenHref(s.href, companySlug));
  if (links.length === 0) return <span />;
  return (
    <nav aria-label="Sources" className="flex flex-wrap gap-2">
      {links.map((s) => (
        <Link
          key={`${s.href}-${s.label}`}
          to={s.href}
          className="inline-flex min-h-10 items-center rounded-control bg-primary/10 px-4 font-semibold text-primary hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

function FeedbackButtons({
  answer,
  onFeedback,
}: {
  answer: ChatAnswer;
  onFeedback: AnswerCardProps['onFeedback'];
}) {
  const choose = (value: boolean) =>
    onFeedback(answer.id, answer.feedback, answer.feedback === value ? null : value);

  return (
    <div role="group" aria-label="Was this helpful?" className="flex items-center gap-2">
      <span aria-hidden="true" className="text-[13px] text-muted-foreground">
        Helpful?
      </span>
      {([true, false] as const).map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={answer.feedback === value}
          onClick={() => choose(value)}
          className={cn(
            'min-h-10 rounded-control border px-3 text-sm font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            answer.feedback === value
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card hover:bg-background',
          )}
        >
          {value ? 'Yes' : 'No'}
        </button>
      ))}
    </div>
  );
}
