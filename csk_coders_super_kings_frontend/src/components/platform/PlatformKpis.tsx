import type { PlatformKpis as Kpis } from '@/api/platform';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCrore } from './platformFormat';

const card = 'rounded-[14px] border border-[#ECE4E2] bg-white p-4';

/** Companies, Active this week, Total spend tracked (₹ Cr), Open issues. */
export function PlatformKpis({ kpis }: { kpis: Kpis | undefined }) {
  const tiles = kpis
    ? [
        { label: 'Companies', value: kpis.companies.toLocaleString('en-IN') },
        { label: 'Active this week', value: kpis.activeThisWeek.toLocaleString('en-IN') },
        { label: 'Total spend tracked', value: formatCrore(kpis.spendTracked) },
        {
          label: 'Open issues',
          value: kpis.openIssues.toLocaleString('en-IN'),
          tone: kpis.openIssues > 0 ? 'text-[#B45309]' : undefined,
        },
      ]
    : null;

  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Key numbers">
      {tiles
        ? tiles.map((t) => (
            <div key={t.label} className={card}>
              <dt className="text-sm text-[#6B5F60]">{t.label}</dt>
              <dd
                className={`mt-1 font-heading text-2xl font-semibold tabular-nums ${t.tone ?? 'text-[#20212B]'}`}
              >
                {t.value}
              </dd>
            </div>
          ))
        : ['a', 'b', 'c', 'd'].map((k) => (
            <div key={k} className={card} aria-hidden="true">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-2 h-7 w-16" />
            </div>
          ))}
    </dl>
  );
}
