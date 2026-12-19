import { Loader2 } from 'lucide-react';
import type { CompanyMembership } from '@/api/me';
import { ROLE_LABEL } from '@/lib/roles';
import { trackSpotlight } from '@/lib/spotlight';
import { cn } from '@/lib/utils';
import { CompanyTile } from './CompanyTile';
import {
  PAUSED_TEXT,
  appsText,
  cardLabel,
  companyUrl,
  lastOpenedText,
  savingsText,
  statusLine,
} from './companyPicker';

interface CompanyCardProps {
  membership: CompanyMembership;
  /** Most recently opened: "Last opened" chip and primary border. */
  isLast: boolean;
  onOpen: (membership: CompanyMembership) => void;
  /** This card is opening. */
  busy: boolean;
  /** Another card is opening, so this one can't be clicked too. */
  disabled: boolean;
}

/**
 * One company. Active companies are a button (click, Enter or Space opens).
 * Paused companies are a plain group, so there's no dead control.
 */
export function CompanyCard({ membership: m, isLast, onOpen, busy, disabled }: CompanyCardProps) {
  const active = m.status === 'ACTIVE';

  const body = (
    <div aria-hidden="true" className="grid grid-cols-1 gap-2">
      <div className="flex items-center gap-2.5">
        <CompanyTile name={m.name} slug={m.slug} logoUrl={m.logoUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{m.name}</p>
          <p className="truncate text-xs text-muted-foreground" title={companyUrl(m.slug)}>
            {companyUrl(m.slug)}
          </p>
        </div>
        {busy ? (
          <Loader2
            className="ml-auto size-4 shrink-0 animate-spin self-start text-primary motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : isLast ? (
          <span className="ml-auto shrink-0 self-start whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
            Last opened
          </span>
        ) : null}
      </div>

      <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
        <span>
          Your role: <span className="font-semibold text-foreground">{ROLE_LABEL[m.role]}</span>
        </span>
        {m.appCount !== undefined && <span>{appsText(m.appCount)}</span>}
      </p>

      {m.savingsFoundInr ? (
        <p className="text-xs font-semibold text-success">{savingsText(m.savingsFoundInr)}</p>
      ) : null}

      <p
        className={cn(
          'text-xs',
          active && m.pendingForYou > 0 ? 'font-medium text-warning' : 'text-muted-foreground',
        )}
      >
        {active ? statusLine(m) : PAUSED_TEXT}
      </p>
    </div>
  );

  // Redesign: company cards are SpotlightCards
  const shell =
    'sw-spotlight w-full min-w-0 rounded-card border bg-card p-4 text-left shadow-[0_1px_2px_rgba(24,24,27,0.04),0_18px_40px_-20px_rgba(24,24,27,0.16)]';

  if (!active) {
    return (
      <div role="group" aria-label={cardLabel(m)} className={cn(shell, 'border-border opacity-60')}>
        {body}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(m)}
      onPointerMove={trackSpotlight}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-label={cardLabel(m)}
      title={lastOpenedText(m.lastOpenedAt) ?? undefined}
      className={cn(
        shell,
        'cursor-pointer transition-colors motion-reduce:transition-none',
        'hover:border-primary active:translate-y-px',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        'disabled:cursor-not-allowed',
        disabled && !busy && 'opacity-60',
        isLast ? 'border-primary ring-1 ring-primary' : 'border-border',
      )}
    >
      {body}
    </button>
  );
}
