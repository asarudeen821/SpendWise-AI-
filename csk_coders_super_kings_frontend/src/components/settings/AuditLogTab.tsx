import { useState } from 'react';
import { Download, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { downloadAuditCsv, type AuditEntry, type AuditType } from '@/api/settings';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { settingsErrorText, useAuditLog } from '@/hooks/useCompanySettings';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { downloadFile } from '@/lib/csv';
import {
  AUDIT_FILTERS,
  AUDIT_TYPE_LABEL,
  formatDateTime,
  type AuditFilterKey,
} from '@/lib/settings';
import { slugify } from '@/lib/slug';
import { cn } from '@/lib/utils';

interface AuditLogTabProps {
  companyId: string;
  companyName: string;
  filter: AuditFilterKey;
  onFilterChange: (filter: AuditFilterKey) => void;
}

const TYPE_STYLE: Record<AuditType, string> = {
  APPROVAL: 'bg-primary/10 text-primary',
  EXECUTION: 'bg-success/10 text-success',
  SETTINGS: 'bg-warning/10 text-warning',
  SIGN_IN: 'bg-muted-foreground/10 text-muted-foreground',
  OTHER: 'border border-border bg-card text-muted-foreground',
};

/** Everything done in the company, newest first. Read only, for owners, admins and finance. */
export function AuditLogTab({ companyId, companyName, filter, onFilterChange }: AuditLogTabProps) {
  const chosen = AUDIT_FILTERS.find((f) => f.key === filter) ?? AUDIT_FILTERS[0];
  const log = useAuditLog(companyId, chosen.type);
  const desktop = useIsDesktop();
  const [downloading, setDownloading] = useState(false);
  const entries = log.data ?? [];

  const download = async () => {
    setDownloading(true);
    try {
      const csv = await downloadAuditCsv(chosen.type);
      const day = new Date().toISOString().slice(0, 10);
      const suffix = chosen.type ? `-${chosen.key}` : '';
      downloadFile(`${slugify(companyName) || 'company'}-audit-log${suffix}-${day}.csv`, csv);
      toast.success('Audit log downloaded');
    } catch (error) {
      toast.error(settingsErrorText(error, "We couldn't download the audit log. Try again."));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <SettingsSection
      title="Audit log"
      description={
        <span className="inline-flex items-center gap-1.5">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          Entries can't be edited or deleted.
        </span>
      }
      actions={
        <Button
          type="button"
          variant="outline"
          onClick={() => void download()}
          disabled={downloading}
        >
          <Download aria-hidden="true" />
          {downloading ? 'Preparing…' : 'Download CSV'}
        </Button>
      }
    >
      <div role="group" aria-label="Show entries" className="mb-4 flex flex-wrap gap-2">
        {AUDIT_FILTERS.map((f) => {
          const on = f.key === chosen.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={on}
              onClick={() => onFilterChange(f.key)}
              className={cn(
                'h-9 rounded-full border px-4 text-sm font-semibold transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                on
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-background',
              )}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {log.isPending ? (
        <AuditSkeleton />
      ) : !log.data ? (
        <InlineError message="We couldn't load the audit log." onRetry={() => void log.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          title={chosen.empty}
          body={
            chosen.type
              ? 'Try another filter, or show every entry.'
              : 'Approvals, changes and sign-ins appear here as they happen.'
          }
          action={
            chosen.type ? (
              <Button type="button" variant="outline" onClick={() => onFilterChange('all')}>
                Show all entries
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {log.isError && (
            <InlineError
              className="mb-4"
              message="We couldn't refresh the audit log."
              onRetry={() => void log.refetch()}
            />
          )}
          {desktop ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">
                  Audit log{chosen.type ? `: ${chosen.label}` : ''}, newest first
                </caption>
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      When
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Who
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      What
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Item
                    </th>
                    <th scope="col" className="py-2 font-semibold">
                      Type
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} className="border-b border-border align-top last:border-0">
                      <td className="whitespace-nowrap py-3 pr-3 tabular-nums">
                        <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                      </td>
                      <td className="py-3 pr-3">
                        <Who entry={e} />
                      </td>
                      <td className="py-3 pr-3">{e.what}</td>
                      <td className="py-3 pr-3">{e.item ?? '—'}</td>
                      <td className="py-3">
                        <TypeBadge type={e.type} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="grid gap-3" aria-label="Audit log, newest first">
              {entries.map((e) => (
                <li
                  key={e.id}
                  className="grid gap-1.5 rounded-card border border-border p-4 text-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <time dateTime={e.at} className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(e.at)}
                    </time>
                    <TypeBadge type={e.type} />
                  </div>
                  <p className="font-semibold">{e.what}</p>
                  {e.item && <p>{e.item}</p>}
                  <Who entry={e} />
                </li>
              ))}
            </ul>
          )}
          {log.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => void log.fetchNextPage()}
                disabled={log.isFetchingNextPage}
              >
                {log.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}
    </SettingsSection>
  );
}

function Who({ entry }: { entry: AuditEntry }) {
  if (!entry.who) return <span className="text-muted-foreground">SpendWise</span>;
  return (
    <span title={entry.who.email} className="font-medium">
      {entry.who.name}
    </span>
  );
}

function TypeBadge({ type }: { type: AuditType }) {
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        TYPE_STYLE[type],
      )}
    >
      {AUDIT_TYPE_LABEL[type]}
    </span>
  );
}

function AuditSkeleton() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-4" aria-hidden="true">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading the audit log
      </span>
    </div>
  );
}
