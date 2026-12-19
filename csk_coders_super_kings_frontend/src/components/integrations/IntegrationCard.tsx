import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  MoreHorizontal,
  PlugZap,
  Unplug,
} from 'lucide-react';
import type { Integration, IntegrationStatus } from '@/api/integrations';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatRelative } from '@/lib/formatRelative';
import { cn } from '@/lib/utils';

const STATUS_LABEL: Record<IntegrationStatus, string> = {
  connected: 'Connected',
  spreadsheet: 'Spreadsheet',
  attention: 'Needs attention',
  'not-connected': 'Not connected',
};

const PILL: Record<IntegrationStatus, string> = {
  connected: 'bg-success/10 text-success',
  spreadsheet: 'bg-primary/10 text-primary',
  attention: 'bg-warning/10 text-warning',
  'not-connected': 'bg-slate-100 text-muted-foreground',
};

function StatusIcon({ status }: { status: IntegrationStatus }) {
  const cls = 'size-3.5';
  if (status === 'connected') return <CheckCircle2 className={cls} aria-hidden="true" />;
  if (status === 'spreadsheet') return <FileSpreadsheet className={cls} aria-hidden="true" />;
  if (status === 'attention') return <AlertTriangle className={cls} aria-hidden="true" />;
  return <PlugZap className={cls} aria-hidden="true" />;
}

/** A round badge with the first letters, until real logos exist. */
function Logo({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-control bg-slate-100 text-sm font-bold text-foreground"
    >
      {letters}
    </span>
  );
}

const lastLine = (i: Integration): string => {
  if (i.status === 'not-connected') return 'Not set up yet';
  if (i.status === 'spreadsheet') {
    return i.lastFileAt ? `Last file ${formatRelative(i.lastFileAt)}` : 'No file yet';
  }
  const when = i.lastSyncAt ? `Last sync ${formatRelative(i.lastSyncAt)}` : 'Never synced';
  return i.status === 'connected' && i.autoEveryHours
    ? `${when} · every ${i.autoEveryHours} hours`
    : when;
};

interface Props {
  item: Integration;
  /** Whether this person may connect, sync and upload. Otherwise the buttons are not shown at all. */
  canManage: boolean;
  busy: boolean;
  onConnect: (i: Integration) => void;
  onSync: (i: Integration) => void;
  onUpload: (i: Integration) => void;
  /** Opens the "Disconnect" confirm. Without it the card has no menu. */
  onDisconnect?: (i: Integration) => void;
}

/** A live connection (working or broken) holds a saved sign-in, so it can be disconnected. */
const canDisconnect = (status: IntegrationStatus) =>
  status === 'connected' || status === 'attention';

export function IntegrationCard({
  item,
  canManage,
  busy,
  onConnect,
  onSync,
  onUpload,
  onDisconnect,
}: Props) {
  const primary =
    item.status === 'connected'
      ? { label: 'Sync now', run: () => onSync(item), variant: 'outline' as const }
      : item.status === 'spreadsheet'
        ? { label: 'Upload latest file', run: () => onUpload(item), variant: 'outline' as const }
        : item.status === 'attention'
          ? { label: 'Fix connection', run: () => onConnect(item), variant: 'default' as const }
          : { label: 'Connect', run: () => onConnect(item), variant: 'default' as const };

  return (
    <Card className="flex flex-col gap-3 p-4" aria-label={item.name}>
      <div className="flex items-start gap-3">
        <Logo name={item.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="font-semibold">{item.name}</h4>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                PILL[item.status],
              )}
            >
              <StatusIcon status={item.status} />
              {STATUS_LABEL[item.status]}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
        </div>
      </div>

      {item.status === 'attention' && item.issue ? (
        <p className="rounded-control bg-warning/10 px-3 py-2 text-sm text-[#7C2D12]">
          {item.issue}
        </p>
      ) : null}

      <p className="text-xs text-muted-foreground">{lastLine(item)}</p>

      {canManage ? (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={primary.variant}
            disabled={busy}
            onClick={primary.run}
            aria-label={`${primary.label}: ${item.name}`}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy && item.status === 'connected' ? 'Syncing…' : primary.label}
          </Button>
          {(item.status === 'not-connected' || item.status === 'attention') &&
          item.canUploadInstead &&
          item.uploadKind ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onUpload(item)}
              aria-label={`Upload CSV instead: ${item.name}`}
            >
              Upload CSV instead
            </Button>
          ) : null}
          {onDisconnect && canDisconnect(item.status) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto w-10 px-0"
                  disabled={busy}
                  aria-label={`More actions for ${item.name}`}
                >
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="text-danger" onSelect={() => onDisconnect(item)}>
                  <Unplug className="size-4" aria-hidden="true" />
                  Disconnect
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
