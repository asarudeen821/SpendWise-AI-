import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { CheckState, Duplicate, DuplicateChoice, ManualCheckResult } from '@/api/manual';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Summary } from '@/lib/manualKinds';
import { cn } from '@/lib/utils';

const ICON: Record<CheckState, { icon: typeof CheckCircle2; tone: string; word: string }> = {
  ok: { icon: CheckCircle2, tone: 'text-success', word: 'Passed' },
  warn: { icon: AlertTriangle, tone: 'text-warning', word: 'Needs a look' },
  error: { icon: XCircle, tone: 'text-danger', word: 'Problem' },
};

interface Props {
  result: ManualCheckResult | undefined;
  loading: boolean;
  fetching: boolean;
  failed: boolean;
  /** Nothing typed yet. */
  idle: boolean;
  duplicate: Duplicate | null;
  choice: DuplicateChoice | null;
  onChoose: (choice: DuplicateChoice) => void;
  summary: Summary | null;
}

export function ChecksPanel({
  result,
  loading,
  fetching,
  failed,
  idle,
  duplicate,
  choice,
  onChoose,
  summary,
}: Props) {
  return (
    <div className="grid content-start gap-4 lg:sticky lg:top-4">
      <Card className="p-5" aria-labelledby="checks-title">
        <div className="flex items-center justify-between gap-2">
          <h3 id="checks-title" className="font-heading text-base font-semibold">
            Checks before saving
          </h3>
          {fetching && !loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />
          ) : null}
        </div>
        {failed ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            We could not run the checks. Keep typing and they will run again.
          </p>
        ) : idle && !result ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Fill in the form and the checks appear here.
          </p>
        ) : loading || !result ? (
          <div className="mt-3 grid gap-3" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : (
          <ul className="mt-3 grid gap-3" aria-live="polite">
            {result.checks.map((c) => {
              const { icon: Icon, tone, word } = ICON[c.state];
              return (
                <li key={c.key} className="flex gap-2.5">
                  <Icon className={cn('mt-0.5 size-4 shrink-0', tone)} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {c.label}
                      <span className="sr-only"> — {word}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{c.note}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {duplicate ? (
        <Card className="border-warning/40 bg-warning/10 p-5" aria-labelledby="dup-title">
          <h3 id="dup-title" className="font-heading text-base font-semibold text-[#7C2D12]">
            This may already exist
          </h3>
          <p className="mt-2 text-sm">{duplicate.summary}</p>
          <div
            className="mt-3 flex flex-wrap gap-2"
            role="group"
            aria-label="Is this the same record?"
          >
            <Button
              type="button"
              size="sm"
              variant={choice === 'update' ? 'default' : 'outline'}
              aria-pressed={choice === 'update'}
              onClick={() => onChoose('update')}
            >
              Update the existing one
            </Button>
            <Button
              type="button"
              size="sm"
              variant={choice === 'separate' ? 'default' : 'outline'}
              aria-pressed={choice === 'separate'}
              onClick={() => onChoose('separate')}
            >
              It’s a separate subscription
            </Button>
          </div>
        </Card>
      ) : null}

      {summary ? (
        <Card className="bg-primary/5 p-5" aria-label={summary.label}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {summary.label}
          </p>
          <p className="mt-1 font-heading text-3xl font-bold text-primary tabular-nums">
            {summary.value}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{summary.detail}</p>
        </Card>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Manual entries are marked “Added manually” with your name in the audit log. If a connected
        system later sends the same record, the system’s data wins and you are told.
      </p>
    </div>
  );
}
