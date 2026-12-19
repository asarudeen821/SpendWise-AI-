import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { ROLE_LABEL } from '@/lib/roles';
import { cn } from '@/lib/utils';

interface CompanySwitcherProps {
  current: Membership;
  /** 'card' fills the sidebar; 'compact' is the name only, for the top bar. */
  variant: 'card' | 'compact';
}

function Tile({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="sw-company-tile grid size-8 shrink-0 place-items-center rounded-lg bg-primary font-heading text-sm font-bold text-white"
    >
      {name.charAt(0)}
    </span>
  );
}

/** Company dropdown: a tick on the current one, then "Add another company". */
export function CompanySwitcher({ current, variant }: CompanySwitcherProps) {
  const { memberships } = useSession();
  const navigate = useNavigate();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Company: ${current.name}. Switch company`}
        className={cn(
          'flex min-w-0 items-center gap-2.5 rounded-control text-left',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          variant === 'card'
            ? 'sw-company w-full border border-border bg-card p-3 hover:bg-background'
            : 'h-10 px-2 hover:bg-background',
        )}
      >
        <Tile name={current.name} />
        <span className="sw-company-text min-w-0 flex-1 leading-tight">
          <span
            className={cn('block truncate font-semibold', variant === 'compact' && 'max-w-[140px]')}
          >
            {current.name}
          </span>
          {variant === 'card' && (
            <span className="sw-company-role block truncate text-xs text-muted-foreground">
              Your role: {ROLE_LABEL[current.role]}
            </span>
          )}
        </span>
        <ChevronsUpDown
          className="sw-company-chevron size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-[260px]">
        <DropdownMenuLabel>Your companies</DropdownMenuLabel>
        {memberships.map((m) => (
          <DropdownMenuItem
            key={m.companyId}
            // Stays on Overview whichever page you were on
            onSelect={() => navigate(paths.overview(m.slug))}
            className="justify-between"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Tile name={m.name} />
              <span className="truncate font-medium">{m.name}</span>
            </span>
            {m.companyId === current.companyId && (
              <Check className="size-4 text-primary" aria-label="Current company" />
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to={paths.onboarding}>
            <Plus className="size-4" aria-hidden="true" />
            Add another company
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
