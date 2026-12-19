import { MoreHorizontal } from 'lucide-react';
import { isPending, type Application, type ApplicationStatus } from '@/api/applications';
import { AppTile } from '@/components/subscriptions/parts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatLakhShort } from '@/lib/formatINR';
import { cn } from '@/lib/utils';

const STATUS: Record<ApplicationStatus, { label: string; className: string }> = {
  APPROVED: { label: 'Approved', className: 'bg-success/10 text-success' },
  NOT_APPROVED: { label: 'Not approved', className: 'bg-warning/10 text-warning' },
  UNDER_REVIEW: { label: 'Under review', className: 'bg-primary/10 text-primary' },
  BLOCKED: { label: 'Blocked', className: 'bg-danger-soft text-danger' },
};

export function StatusPill({ status }: { status: ApplicationStatus }) {
  const s = STATUS[status];
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        s.className,
      )}
    >
      {s.label}
    </span>
  );
}

/** Tile, name and "Category · owner X" as on the board. */
export function AppCell({ app }: { app: Application }) {
  const owner = app.owner?.name ?? app.requestedBy ?? 'Unknown';
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AppTile name={app.name} />
      <div className="min-w-0">
        <p className="truncate font-semibold">{app.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {app.category ?? 'Uncategorised'} · owner {owner}
        </p>
      </div>
    </div>
  );
}

/** "₹1.1 L", or "Free plan" for a free app nobody pays for. */
export function YearlyCost({ app }: { app: Application }) {
  if (app.freePlan) return <span className="font-semibold">Free plan</span>;
  return (
    <span className="font-semibold tabular-nums">{formatLakhShort(app.yearlySpend.value)}</span>
  );
}

export type RowAction = 'approve' | 'move' | 'ask-owner' | 'decide' | 'block';

interface ActionsProps {
  app: Application;
  /** False for roles that only read: no buttons at all. */
  canManage: boolean;
  onAction: (action: RowAction, app: Application) => void;
  className?: string;
}

/**
 * Buttons for an app waiting for a decision: Approve, then "Move to {alternative}" when there's an
 * approved one, "Decide" when someone asked for it, otherwise "Ask an owner". "Block or replace" is in
 * the "More actions" menu. Approved and blocked apps have no buttons here.
 */
export function RowActions({ app, canManage, onAction, className }: ActionsProps) {
  if (!canManage || !isPending(app)) return null;
  const second: { action: RowAction; label: string } =
    app.status === 'UNDER_REVIEW'
      ? { action: 'decide', label: 'Decide' }
      : app.alternative
        ? { action: 'move', label: `Move to ${app.alternative.label}` }
        : { action: 'ask-owner', label: 'Ask an owner' };

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Button
        size="sm"
        variant="outline"
        className="border-success/40 text-success hover:bg-success/5"
        onClick={() => onAction('approve', app)}
        aria-label={`Approve ${app.name}`}
      >
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="text-primary"
        onClick={() => onAction(second.action, app)}
        aria-label={`${second.label}: ${app.name}`}
      >
        {second.label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="w-10 px-0"
            aria-label={`More actions for ${app.name}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onAction('block', app)}>
            Block or replace
          </DropdownMenuItem>
          {second.action !== 'ask-owner' && (
            <DropdownMenuItem onSelect={() => onAction('ask-owner', app)}>
              Ask an owner
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
