import { forwardRef } from 'react';
import type { Application } from '@/api/applications';
import { Skeleton } from '@/components/ui/skeleton';
import { AppCell, RowActions, StatusPill, YearlyCost, type RowAction } from './parts';

export interface ListProps {
  items: Application[];
  canManage: boolean;
  onAction: (action: RowAction, app: Application) => void;
}

const COLUMNS = [
  'App',
  'Status',
  'How we found it',
  'Users',
  'Subscriptions',
  'Yearly cost',
  'What to do',
];

/** From 768px up. Focusable so "Review them" can move keyboard focus to it. */
export const ApplicationsTable = forwardRef<HTMLTableElement, ListProps>(function ApplicationsTable(
  { items, canManage, onAction },
  ref,
) {
  return (
    <div className="overflow-x-auto">
      <table
        ref={ref}
        tabIndex={-1}
        className="w-full min-w-[960px] border-collapse text-sm focus:outline-none"
      >
        <caption className="sr-only">Apps people use at the company</caption>
        <thead className="bg-background/60">
          <tr>
            {COLUMNS.map((c) => (
              <th
                key={c}
                scope="col"
                className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground first:pl-5"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className="border-t border-border align-middle">
              <td className="py-3.5 pl-5 pr-4">
                <AppCell app={a} />
              </td>
              <td className="px-4 py-3.5">
                <StatusPill status={a.status} />
              </td>
              <td className="px-4 py-3.5 text-muted-foreground">{a.foundVia}</td>
              <td className="px-4 py-3.5 tabular-nums">{a.users.toLocaleString('en-IN')}</td>
              <td className="px-4 py-3.5 tabular-nums">{a.subscriptions}</td>
              <td className="px-4 py-3.5">
                <YearlyCost app={a} />
              </td>
              <td className="px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <p className="min-w-[160px] max-w-[240px] flex-1 text-xs text-muted-foreground">
                    {a.advice}
                  </p>
                  <RowActions app={a} canManage={canManage} onAction={onAction} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

/** Under 768px: one card per app with the same facts. */
export function ApplicationCards({ items, canManage, onAction }: ListProps) {
  return (
    <ul aria-label="Apps people use at the company" className="grid divide-y divide-border">
      {items.map((a) => (
        <li key={a.id} className="grid gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <AppCell app={a} />
            <StatusPill status={a.status} />
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">How we found it</dt>
              <dd>{a.foundVia}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Users</dt>
              <dd className="tabular-nums">{a.users.toLocaleString('en-IN')}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Yearly cost</dt>
              <dd>
                <YearlyCost app={a} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Subscriptions</dt>
              <dd className="tabular-nums">{a.subscriptions}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">{a.advice}</p>
          <RowActions app={a} canManage={canManage} onAction={onAction} />
        </li>
      ))}
    </ul>
  );
}

export function ApplicationsSkeleton({ desktop }: { desktop: boolean }) {
  return (
    <div aria-hidden="true" className="grid divide-y divide-border">
      {Array.from({ length: desktop ? 8 : 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="size-8 rounded-lg" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
          {desktop && <Skeleton className="h-6 w-24 rounded-full" />}
          {desktop && <Skeleton className="h-4 w-32" />}
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}
