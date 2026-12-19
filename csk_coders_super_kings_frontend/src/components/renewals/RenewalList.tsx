import { CalendarPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { RenewalItem, RenewalsResponse } from '@/api/renewals';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/formatDate';
import { formatLakhShort } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import {
  CHOICE_LABEL,
  IN_APPROVAL,
  STATUS_TONE,
  costLine,
  noticeText,
  noticeUrgent,
  suggestionText,
  vendorNote,
} from './labels';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const monthLabel = (ym: string) => `${LONG_MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export const rowDomId = (id: string) => `renewal-${id}`;

export interface RowActions {
  slug: string;
  canDecide: (item: RenewalItem) => boolean;
  onDecide: (item: RenewalItem) => void;
  onView: (item: RenewalItem) => void;
  onCalendar: (item: RenewalItem) => void;
}

/** "Renew as is · decided by Arun K. on 1 Dec 2026" */
export const decidedText = (item: RenewalItem) =>
  item.decision
    ? `${CHOICE_LABEL[item.decision.choice]}${item.decision.seats ? ` (${item.decision.seats.toLocaleString('en-IN')} seats)` : ''} · decided by ${item.decision.decidedBy?.name ?? 'someone'} on ${formatDate(item.decision.decidedAt.slice(0, 10))}`
    : null;

function MainButton({ item, actions }: { item: RenewalItem; actions: RowActions }) {
  const full = 'w-full md:w-auto';
  if (IN_APPROVAL.includes(item.status) && item.approval) {
    return (
      <Button asChild variant="outline" size="sm" className={full}>
        <Link
          to={paths.companyPage(
            actions.slug,
            `approvals?id=${encodeURIComponent(item.approval.ref)}`,
          )}
          aria-label={`See progress of ${item.app} in Approvals (${item.approval.ref})`}
        >
          See progress
        </Link>
      </Button>
    );
  }
  const may = actions.canDecide(item);
  if (may && item.status === 'NEEDS_DECISION') {
    return (
      <Button
        size="sm"
        className={full}
        onClick={() => actions.onDecide(item)}
        aria-label={`Decide now on ${item.app}`}
      >
        Decide now
      </Button>
    );
  }
  if (may && (item.status === 'UPCOMING' || item.status === 'AUTO_RENEWS')) {
    return (
      <Button
        variant="outline"
        size="sm"
        className={full}
        onClick={() => actions.onDecide(item)}
        aria-label={`Decide on ${item.app}`}
      >
        Decide
      </Button>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      className={full}
      onClick={() => actions.onView(item)}
      aria-label={`View ${item.app}`}
    >
      View
    </Button>
  );
}

function RenewalRow({
  item,
  actions,
  highlighted,
}: {
  item: RenewalItem;
  actions: RowActions;
  highlighted: boolean;
}) {
  const d = item.renewalDate;
  const decided = decidedText(item);
  const vendor = vendorNote(item);
  const showSuggestion = item.status === 'NEEDS_DECISION' || item.status === 'UPCOMING';
  const label = [
    item.app,
    `renews ${formatDate(d)}`,
    `notice date ${noticeText(item)}`,
    item.statusLabel,
    decided,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <li
      id={rowDomId(item.id)}
      tabIndex={-1}
      aria-label={label}
      className={cn(
        'scroll-mt-24 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid md:grid-cols-[56px_minmax(0,1fr)_150px_150px_auto] md:items-center md:gap-4 md:px-5',
        highlighted && 'bg-primary/5',
      )}
    >
      <div className="flex items-start gap-3 md:contents">
        <div
          className="grid w-12 shrink-0 justify-items-center rounded-control border border-border py-1 text-center md:w-14"
          aria-hidden="true"
        >
          <span className="font-heading text-lg font-semibold leading-tight">
            {Number(d.slice(8, 10))}
          </span>
          <span className="text-xs text-muted-foreground">{MONTHS[Number(d.slice(5, 7)) - 1]}</span>
        </div>
        <div className="min-w-0">
          <p className="font-semibold">
            {item.app}
            {vendor ? <span className="font-normal text-muted-foreground"> · {vendor}</span> : null}
          </p>
          <p className="text-sm text-muted-foreground">{costLine(item, formatLakhShort)}</p>
          {showSuggestion ? <p className="mt-0.5 text-sm">{suggestionText(item)}</p> : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 md:contents">
        <div className="text-sm">
          <p className="text-xs text-muted-foreground">Notice date</p>
          <p className={cn('font-medium', noticeUrgent(item) && 'text-danger')}>
            {noticeText(item)}
          </p>
        </div>
        <div>
          <Badge variant={STATUS_TONE[item.status]}>{item.statusLabel}</Badge>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 md:mt-0 md:justify-end">
        <div className="flex-1 md:flex-none">
          <MainButton item={item} actions={actions} />
        </div>
        {!item.noticePassed && (
          <Button
            variant="outline"
            size="sm"
            className="w-10 shrink-0 px-0"
            onClick={() => actions.onCalendar(item)}
            aria-label={`Add the ${item.app} notice date to my calendar`}
            title="Add to my calendar"
          >
            <CalendarPlus className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
    </li>
  );
}

/** The renewals, grouped by month ("December 2026"), each month a card of rows. */
export function RenewalList({
  items,
  groups,
  actions,
  highlightId,
}: {
  items: RenewalItem[];
  groups: RenewalsResponse['groups'];
  actions: RowActions;
  highlightId: string | null;
}) {
  const byMonth = new Map<string, RenewalItem[]>();
  for (const i of items) {
    const m = i.renewalDate.slice(0, 7);
    byMonth.set(m, [...(byMonth.get(m) ?? []), i]);
  }
  const labels = new Map(groups.map((g) => [g.month, g.label]));
  return (
    <div className="grid gap-5">
      {[...byMonth.entries()].map(([month, rows]) => {
        const label = labels.get(month) ?? monthLabel(month);
        const headingId = `renewals-${month}`;
        return (
          <section key={month} aria-labelledby={headingId} className="grid gap-2">
            <h2 id={headingId} className="font-heading text-base font-semibold">
              {label}
            </h2>
            <Card className="overflow-hidden">
              <ul aria-label={`Renewals in ${label}`} className="divide-y divide-border">
                {rows.map((i) => (
                  <RenewalRow
                    key={i.id}
                    item={i}
                    actions={actions}
                    highlighted={i.id === highlightId}
                  />
                ))}
              </ul>
            </Card>
          </section>
        );
      })}
    </div>
  );
}

export function RenewalListSkeleton() {
  return (
    <div className="grid gap-5" aria-hidden="true" data-testid="renewals-skeleton">
      {[0, 1].map((g) => (
        <div key={g} className="grid gap-2">
          <Skeleton className="h-4 w-32" />
          <Card className="divide-y divide-border">
            {[0, 1, 2].map((r) => (
              <div key={r} className="flex items-center gap-4 p-4">
                <Skeleton className="size-12" />
                <div className="grid flex-1 gap-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-64" />
                </div>
                <Skeleton className="hidden h-8 w-24 md:block" />
              </div>
            ))}
          </Card>
        </div>
      ))}
    </div>
  );
}
