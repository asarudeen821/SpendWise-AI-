import { AlertTriangle, CheckCircle2, Clock, Plug } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Membership } from '@/api/auth';
import type { Integration, IntegrationGroup } from '@/api/integrations';
import { InlineError } from '@/components/common/InlineError';
import { EmptyState } from '@/components/common/EmptyState';
import { DataChecksCard } from '@/components/integrations/DataChecksCard';
import { DisconnectDialog } from '@/components/integrations/DisconnectDialog';
import { ImportDialog } from '@/components/integrations/ImportDialog';
import { IntegrationCard } from '@/components/integrations/IntegrationCard';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useConnect, useDataChecks, useIntegrations, useSync } from '@/hooks/useIntegrations';
import { formatRelative } from '@/lib/formatRelative';
import type { TemplateKind } from '@/lib/onboardingOptions';
import { canAddManually } from '@/lib/manualKinds';
import { oauthErrorText } from '@/lib/oauthErrors';
import { canManageIntegrations } from '@/lib/roles';
import { cn } from '@/lib/utils';

const GROUPS: { id: IntegrationGroup; title: string }[] = [
  { id: 'finance', title: 'Finance systems' },
  { id: 'procurement', title: 'Procurement systems' },
  { id: 'employees', title: 'Employee systems' },
  { id: 'vendor-apis', title: 'Software vendor APIs' },
];

type Chip = 'all' | 'attention' | IntegrationGroup;
const CHIPS: { id: Chip; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'finance', label: 'Finance' },
  { id: 'procurement', label: 'Procurement' },
  { id: 'employees', label: 'Employees' },
  { id: 'vendor-apis', label: 'Vendor APIs' },
];
const isChip = (v: string | null): v is Chip => CHIPS.some((c) => c.id === v);

function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Plug;
  tone: string;
}) {
  return (
    <div className="rounded-card border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <Icon className={cn('size-4', tone)} aria-hidden="true" />
      </div>
      <p className="mt-2 font-heading text-2xl font-bold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** /m/:merchantSlug/integrations */
export default function Integrations() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Integrations · ${company.name}`);
  const role = company.role;
  const canManage = canManageIntegrations(role);
  const list = useIntegrations();
  const checks = useDataChecks();
  const connect = useConnect();
  const sync = useSync();
  const [params, setParams] = useSearchParams();
  const chip: Chip = isChip(params.get('show')) ? (params.get('show') as Chip) : 'all';
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ kind: TemplateKind; item: Integration | null } | null>(
    null,
  );
  const [disconnecting, setDisconnecting] = useState<Integration | null>(null);

  const items = list.data?.items;

  // Back from the provider's sign-in page: ?connected=<key> or ?error=<code>. Say so once, then tidy the URL.
  const returned = useRef(false);
  const connectedKey = params.get('connected');
  const oauthError = params.get('error');
  const listFailed = list.isError;
  useEffect(() => {
    if (returned.current || (connectedKey === null && oauthError === null)) return;
    if (connectedKey !== null && !items && !listFailed) return; // wait for the list, for the system's name
    returned.current = true;
    if (connectedKey !== null) {
      const name = items?.find((i) => i.key === connectedKey)?.name ?? 'The system';
      toast.success(`${name} is connected`);
    } else if (oauthError !== null) {
      toast.error(oauthErrorText(oauthError));
    }
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('connected');
        next.delete('error');
        return next;
      },
      { replace: true },
    );
  }, [connectedKey, oauthError, items, listFailed, setParams]);
  const shown = useMemo(
    () =>
      (items ?? []).filter((i) =>
        chip === 'all' ? true : chip === 'attention' ? i.status === 'attention' : i.group === chip,
      ),
    [items, chip],
  );

  const run = (fn: (i: Integration) => Promise<unknown>) => async (i: Integration) => {
    setBusyKey(i.key);
    try {
      await fn(i);
    } finally {
      setBusyKey(null);
    }
  };
  const onConnect = run((i) => connect.mutateAsync(i).catch(() => undefined));
  const onSync = run((i) => sync.mutateAsync(i).catch(() => undefined));
  const onUpload = (i: Integration) => setUpload({ kind: i.uploadKind ?? 'invoices', item: i });

  const s = list.data?.summary;

  return (
    <div className="grid gap-6">
      <header>
        <h2 className="font-heading text-2xl font-bold">Integrations</h2>
        <p className="mt-1 text-muted-foreground">Connect the systems SpendWise learns from.</p>
      </header>

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {list.isPending ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)
        ) : s ? (
          <>
            <Kpi
              label="Connected"
              value={String(s.connected)}
              icon={Plug}
              tone="text-primary"
              hint="systems and files"
            />
            <Kpi
              label="Vendor apps with usage data"
              value={`${s.vendorApps.withUsage} of ${s.vendorApps.total}`}
              icon={CheckCircle2}
              tone="text-success"
            />
            <Kpi
              label="Needs attention"
              value={String(s.needsAttention)}
              icon={AlertTriangle}
              tone={s.needsAttention > 0 ? 'text-warning' : 'text-muted-foreground'}
            />
            <Kpi
              label="Last full sync"
              value={s.lastFullSyncAt ? formatRelative(s.lastFullSyncAt) : 'Not yet'}
              icon={Clock}
              tone="text-muted-foreground"
              hint={s.nextSyncInHours ? `Next one in about ${s.nextSyncInHours} hours` : undefined}
            />
          </>
        ) : null}
      </section>

      <DataChecksCard
        slug={company.slug}
        data={checks.data}
        loading={checks.isPending}
        failed={checks.isError}
        onRetry={() => void checks.refetch()}
        canImport={canManage}
        canAdd={canAddManually(role)}
        onImport={() => setUpload({ kind: 'subscriptions', item: null })}
      />

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={chip === c.id}
            onClick={() =>
              setParams(
                (p) => {
                  const next = new URLSearchParams(p);
                  if (c.id === 'all') next.delete('show');
                  else next.set('show', c.id);
                  return next;
                },
                { replace: true },
              )
            }
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              chip === c.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card hover:bg-slate-50',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      {list.isError ? (
        <InlineError
          message="We could not load your integrations."
          onRetry={() => void list.refetch()}
        />
      ) : list.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          title={chip === 'attention' ? 'Everything is working' : 'Nothing here yet'}
          body={
            chip === 'attention'
              ? 'No connection needs a fix right now.'
              : 'There are no systems in this group.'
          }
          action={
            chip !== 'all' ? (
              <button
                type="button"
                className="rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setParams({}, { replace: true })}
              >
                Show all
              </button>
            ) : undefined
          }
        />
      ) : (
        GROUPS.map((g) => {
          const group = shown.filter((i) => i.group === g.id);
          if (group.length === 0) return null;
          return (
            <section key={g.id} aria-labelledby={`grp-${g.id}`}>
              <h3 id={`grp-${g.id}`} className="mb-3 font-heading text-lg font-semibold">
                {g.title}
              </h3>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {group.map((i) => (
                  <li key={i.key} className="grid">
                    <IntegrationCard
                      item={i}
                      canManage={canManage}
                      busy={busyKey === i.key}
                      onConnect={onConnect}
                      onSync={onSync}
                      onUpload={onUpload}
                      onDisconnect={setDisconnecting}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      {canManage && upload ? (
        <ImportDialog
          open
          onOpenChange={(o) => !o && setUpload(null)}
          kind={upload.kind}
          source={upload.item?.key}
          sourceName={upload.item?.name}
          onKindChange={(kind) => setUpload((u) => (u ? { ...u, kind } : u))}
        />
      ) : null}

      {canManage ? (
        <DisconnectDialog item={disconnecting} onClose={() => setDisconnecting(null)} />
      ) : null}
    </div>
  );
}
