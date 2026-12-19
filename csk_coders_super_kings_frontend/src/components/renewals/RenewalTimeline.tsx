import type { RenewalStatus, RenewalsResponse } from '@/api/renewals';
import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';

const DOT: Record<RenewalStatus, string> = {
  NEEDS_DECISION: 'bg-danger',
  BEING_APPROVED: 'bg-warning',
  RENEWING_AS_IS: 'bg-success',
  CHANGING: 'bg-success',
  CANCELLING: 'bg-success',
  AUTO_RENEWS: 'bg-muted-foreground/40',
  UPCOMING: 'bg-muted-foreground/40',
};
const WORDS: Record<RenewalStatus, string> = {
  NEEDS_DECISION: 'needs a decision',
  BEING_APPROVED: 'being approved',
  RENEWING_AS_IS: 'renewing as is',
  CHANGING: 'change approved',
  CANCELLING: 'cancel approved',
  AUTO_RENEWS: 'renews automatically',
  UPCOMING: 'upcoming',
};
const LEGEND: { label: string; cls: string }[] = [
  { label: 'Needs a decision', cls: 'bg-danger' },
  { label: 'Being approved', cls: 'bg-warning' },
  { label: 'Decided', cls: 'bg-success' },
  { label: 'Later', cls: 'bg-muted-foreground/40' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * A slim strip of the months in the window with a dot per renewal; each dot jumps to its row.
 * Hidden on phones, where the list itself is the timeline.
 */
export function RenewalTimeline({
  timeline,
  onPick,
}: {
  timeline: RenewalsResponse['timeline'];
  onPick: (id: string) => void;
}) {
  if (timeline.length === 0) return null;
  const dates = timeline.map((t) => t.date).sort();
  const first = new Date(utc(dates[0]!));
  const last = new Date(utc(dates[dates.length - 1]!));
  const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1);
  const end = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
  const span = end - start;
  const months: { label: string; at: number }[] = [];
  for (let d = new Date(start); d.getTime() < end; d.setUTCMonth(d.getUTCMonth() + 1)) {
    months.push({
      label: `${MONTHS[d.getUTCMonth()]}${d.getUTCMonth() === 0 || months.length === 0 ? ` ${d.getUTCFullYear()}` : ''}`,
      at: ((d.getTime() - start) / span) * 100,
    });
  }

  return (
    <section
      aria-label="Renewal timeline"
      className="hidden rounded-card border border-border bg-card px-5 pb-3 pt-4 md:block"
    >
      <div className="relative h-8">
        <div className="absolute inset-x-0 top-1/2 h-px bg-border" aria-hidden="true" />
        {months.map((m) => (
          <span
            key={m.label}
            className="absolute top-0 h-full w-px bg-border"
            style={{ left: `${m.at}%` }}
            aria-hidden="true"
          />
        ))}
        <ul className="contents">
          {timeline.map((t) => (
            <li key={t.id} className="contents">
              <button
                type="button"
                onClick={() => onPick(t.id)}
                title={`${t.app} · ${formatDate(t.date)}`}
                aria-label={`${t.app} renews ${formatDate(t.date)}, ${WORDS[t.status]}`}
                className={cn(
                  'absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 before:absolute before:-inset-2 before:content-[""]',
                  DOT[t.status],
                )}
                style={{ left: `${((utc(t.date) - start) / span) * 100}%` }}
              />
            </li>
          ))}
        </ul>
      </div>
      <div className="relative mt-1 h-4 text-xs text-muted-foreground" aria-hidden="true">
        {months.map((m) => (
          <span key={m.label} className="absolute pl-1" style={{ left: `${m.at}%` }}>
            {m.label}
          </span>
        ))}
      </div>
      <ul
        className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-label="Key"
      >
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <span className={cn('size-2 rounded-full', l.cls)} aria-hidden="true" />
            {l.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
