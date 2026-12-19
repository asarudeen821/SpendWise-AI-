import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Subscription, SubscriptionSort } from '@/api/subscriptions';
import { Checkbox } from '@/components/ui/checkbox';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { AppTile, AttentionCell, RenewsCell, SeatsCell } from './parts';

export interface ListProps {
  items: Subscription[];
  slug: string;
  /** Rows can be ticked (hidden for roles that can't change anything). */
  selectable: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

interface TableProps extends ListProps {
  sort: string | undefined;
  onSort: (key: SubscriptionSort) => void;
  onToggleAll: () => void;
}

const appLink = (slug: string, id: string) => paths.companyPage(slug, `subscriptions/${id}`);

function SortHeader({
  label,
  field,
  sort,
  onSort,
}: {
  label: string;
  field: SubscriptionSort;
  sort: string | undefined;
  onSort: (key: SubscriptionSort) => void;
}) {
  const active = sort === field ? 'asc' : sort === `-${field}` ? 'desc' : null;
  const Icon = active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ChevronsUpDown;
  return (
    <th
      scope="col"
      aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}
      className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground"
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="-mx-1 flex items-center gap-1 rounded-sm px-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
        <Icon className="size-3" aria-hidden="true" />
      </button>
    </th>
  );
}

/** The server sorts by app, cost and renewal only, so the other columns are plain headings. */
function PlainHeader({ label }: { label: string }) {
  return (
    <th scope="col" className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
      {label}
    </th>
  );
}

/** Desktop table: from 768px up. Below that the same rows are shown as cards. */
export function SubscriptionsTable({
  items,
  slug,
  selectable,
  selected,
  onToggle,
  sort,
  onSort,
  onToggleAll,
}: TableProps) {
  const allTicked = items.length > 0 && items.every((s) => selected.has(s.id));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <caption className="sr-only">Apps your company pays for</caption>
        <thead className="border-b border-border">
          <tr>
            {selectable && (
              <th scope="col" className="w-10 py-2.5 pl-4">
                <Checkbox
                  aria-label="Select all apps on this page"
                  checked={allTicked}
                  onCheckedChange={onToggleAll}
                />
              </th>
            )}
            <SortHeader label="App" field="name" sort={sort} onSort={onSort} />
            <PlainHeader label="Owner" />
            <PlainHeader label="Seats in use" />
            <SortHeader label="Yearly cost" field="cost" sort={sort} onSort={onSort} />
            <SortHeader label="Renews" field="renews" sort={sort} onSort={onSort} />
            <th
              scope="col"
              className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground"
            >
              What needs attention
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => (
            <tr
              key={s.id}
              className="border-b border-border last:border-b-0 hover:bg-background/60"
            >
              {selectable && (
                <td className="py-3 pl-4">
                  <Checkbox
                    aria-label={`Select ${s.name}`}
                    checked={selected.has(s.id)}
                    onCheckedChange={() => onToggle(s.id)}
                  />
                </td>
              )}
              <td className="px-3 py-3">
                <Link
                  to={appLink(slug, s.id)}
                  className="flex items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AppTile name={s.name} />
                  <span>
                    <span className="block font-semibold">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">{s.category}</span>
                  </span>
                </Link>
              </td>
              <td className="px-3 py-3">
                {s.owner?.name ?? <span className="text-muted-foreground">No owner</span>}
              </td>
              <td className="px-3 py-3">
                <SeatsCell used={s.seatsUsed} paid={s.seatsPaid} />
              </td>
              <td className="whitespace-nowrap px-3 py-3 font-semibold">
                {formatINR(s.yearlyCost)}
              </td>
              <td className="whitespace-nowrap px-3 py-3">
                <RenewsCell iso={s.renewsOn} />
              </td>
              <td className="px-3 py-3">
                <AttentionCell attention={s.attention} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
