import { Link } from 'react-router-dom';
import { Checkbox } from '@/components/ui/checkbox';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { AppTile, AttentionCell, RenewsCell, SeatsCell } from './parts';
import type { ListProps } from './SubscriptionsTable';

/** Under 768px each app is a card instead of a table row. */
export function SubscriptionCards({ items, slug, selectable, selected, onToggle }: ListProps) {
  return (
    <ul className="grid gap-3 p-3">
      {items.map((s) => (
        <li key={s.id} className="rounded-control border border-border p-3">
          <div className="flex items-start gap-3">
            {selectable && (
              <Checkbox
                className="mt-2"
                aria-label={`Select ${s.name}`}
                checked={selected.has(s.id)}
                onCheckedChange={() => onToggle(s.id)}
              />
            )}
            <Link
              to={paths.companyPage(slug, `subscriptions/${s.id}`)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AppTile name={s.name} />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{s.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {s.category} · {s.plan}
                </span>
              </span>
            </Link>
            <span className="whitespace-nowrap font-semibold">{formatINR(s.yearlyCost)}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Owner</dt>
              <dd>{s.owner?.name ?? 'No owner'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Renews</dt>
              <dd>
                <RenewsCell iso={s.renewsOn} />
              </dd>
            </div>
            <div>
              <dt className="mb-1 text-xs text-muted-foreground">Seats in use</dt>
              <dd>
                <SeatsCell used={s.seatsUsed} paid={s.seatsPaid} />
              </dd>
            </div>
            <div>
              <dt className="mb-1 text-xs text-muted-foreground">What needs attention</dt>
              <dd>
                <AttentionCell attention={s.attention} />
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
