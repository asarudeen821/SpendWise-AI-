import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';
import { daysUntil } from './vendorFormat';

/** Renewals in the next 7 days are shown in red. */
export function RenewalDate({ iso, className }: { iso: string | null; className?: string }) {
  if (!iso) return <span className={cn('text-muted-foreground', className)}>—</span>;
  const soon = daysUntil(iso) <= 7;
  return (
    <span className={cn('whitespace-nowrap', soon && 'font-semibold text-danger', className)}>
      {formatDate(iso)}
      {soon && <span className="sr-only"> (within a week)</span>}
    </span>
  );
}

/** The vendor's initial in a tile; stands in for a logo. */
export function VendorLogo({ name, size = 'sm' }: { name: string; size?: 'sm' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-control border border-border bg-background font-heading font-semibold text-foreground',
        size === 'sm' ? 'size-8 text-xs' : 'size-11 text-base',
      )}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
