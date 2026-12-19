import { useId, useState } from 'react';
import type { Idea } from '@/api/recommendations';
import { Button } from '@/components/ui/button';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';
import { TYPE_LABEL, TYPE_PILL } from './labels';

interface Props {
  idea: Idea;
  /** False for roles that cannot act: no checkbox and no buttons. */
  canAct: boolean;
  checked: boolean;
  busy: boolean;
  onToggle: () => void;
  onNotNow: () => void;
  onSend: () => void;
}

export function IdeaCard({ idea, canAct, checked, busy, onToggle, onNotNow, onSend }: Props) {
  const [open, setOpen] = useState(false);
  const evidenceId = useId();

  return (
    <SpotlightCard
      className={cn(
        'rounded-card border border-border bg-card p-4 shadow-[0_1px_2px_rgba(24,24,27,0.04),0_18px_40px_-20px_rgba(24,24,27,0.16)] sm:px-5',
        checked && 'border-primary',
      )}
    >
      <div className="flex gap-3">
        {canAct && (
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={`Choose: ${idea.title}`}
            className="mt-1 size-4 shrink-0 accent-primary"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className={cn('rounded-full px-2.5 py-0.5 font-semibold', TYPE_PILL[idea.type])}>
              {TYPE_LABEL[idea.type]}
            </span>
            <span>
              {idea.app} · Owner {idea.owner?.name ?? 'not set'} · {idea.confidence} confidence
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="font-semibold">{idea.title}</h3>
              <p className="mt-0.5 text-sm text-muted-foreground">{idea.reason}</p>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={evidenceId}
                onClick={() => setOpen((v) => !v)}
                className="mt-1 rounded-sm text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                How do we know?
              </button>
              {open && (
                <ul id={evidenceId} className="mt-2 grid list-disc gap-1 pl-5 text-sm">
                  {idea.evidence.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
              <p className="font-heading text-xl font-semibold text-success">
                {formatINR(idea.saving)} a year
              </p>
              {canAct && (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={busy} onClick={onNotNow}>
                    Not now
                  </Button>
                  <Button size="sm" disabled={busy} onClick={onSend}>
                    Send for approval
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </SpotlightCard>
  );
}
