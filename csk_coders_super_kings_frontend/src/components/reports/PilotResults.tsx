import { ArrowRight, Download, TrendingDown, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { PilotMetric, PilotReport } from '@/api/reports';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDownloadPilot } from '@/hooks/useReports';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-09-01" → "1 Sep", as on the board (some browsers write "Sept" for September). */
function dayMonth(isoDate: string) {
  const [, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  return month && day ? `${day} ${MONTHS[month - 1]}` : isoDate;
}

/** Did the number move the right way? Spend and unused seats should go down; seats in use, up. */
const improved = (m: PilotMetric) => (m.lowerIsBetter ? m.after < m.before : m.after > m.before);

function Bar({
  label,
  value,
  share,
  tone,
}: {
  label: string;
  value: string;
  share: number;
  tone: 'before' | 'after';
}) {
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span
          className={cn(
            'font-semibold tabular-nums',
            tone === 'after' ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {value}
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-[#f4ecea]" aria-hidden="true">
        <div
          className={cn(
            'sw-bar-grow h-full rounded-full',
            tone === 'after' ? 'bg-gradient-to-r from-[#8c5f4f] to-[#6e4848]' : 'bg-[#a2918d]',
          )}
          style={{ width: `${Math.max(share * 100, 2)}%` }}
        />
      </div>
    </div>
  );
}

function MetricCard({
  metric,
  before,
  after,
}: {
  metric: PilotMetric;
  before: string;
  after: string;
}) {
  const top = Math.max(metric.before, metric.after, 1);
  const good = improved(metric);
  const same = metric.before === metric.after;
  const Trend = metric.after < metric.before ? TrendingDown : TrendingUp;
  return (
    <SpotlightCard tile className="sw-lift grid content-between gap-4 p-4">
      <h3 className="text-sm font-semibold text-foreground">{metric.label}</h3>
      <div className="grid gap-2.5">
        <Bar
          label={before}
          value={metric.beforeFormatted}
          share={metric.before / top}
          tone="before"
        />
        <Bar label={after} value={metric.afterFormatted} share={metric.after / top} tone="after" />
      </div>
      <p
        className={cn(
          'inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold',
          same
            ? 'bg-[#f4ecea] text-muted-foreground'
            : good
              ? 'bg-[#ecfdf5] text-success'
              : 'bg-danger-soft text-danger',
        )}
      >
        {!same && <Trend className="size-3.5" aria-hidden="true" />}
        {metric.changeFormatted}
        <span className="sr-only">{same ? ', no change' : good ? ', better' : ', worse'}</span>
      </p>
    </SpotlightCard>
  );
}

export function PilotResultsSkeleton() {
  return (
    <Card className="grid gap-5 p-5">
      <Skeleton className="h-6 w-72" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-40 rounded-card" />
        ))}
      </div>
      <Skeleton className="h-5 w-full max-w-2xl" />
    </Card>
  );
}

/** "Pilot results: Design, Sales and IT", before the pilot against after it. */
export function PilotResults({ report, slug }: { report: PilotReport; slug: string }) {
  const download = useDownloadPilot();
  const before = `Before ${dayMonth(report.beforeDate)}`;
  const after = `After ${dayMonth(report.afterDate)}`;
  const { spend, savingsFound, applied, realised } = report.summary;

  return (
    <Card aria-labelledby="pilot-heading" role="region" className="grid gap-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="pilot-heading" className="font-heading text-lg font-semibold">
            {report.title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {before} vs {after}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => download.mutate()}
            disabled={download.isPending}
          >
            <Download aria-hidden="true" />
            {download.isPending ? 'Making the PDF…' : 'Download as PDF'}
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link to={paths.companyPage(slug, 'execution')} className="text-primary">
              See execution tasks
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <div className="sw-stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {report.metrics.map((m) => (
          <MetricCard key={m.key} metric={m} before={before} after={after} />
        ))}
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-control bg-background px-4 py-3 text-sm">
        <span>
          Yearly spend <strong className="font-semibold">{spend.formatted}</strong>
        </span>
        <span aria-hidden="true" className="text-border">
          ·
        </span>
        <span>
          Savings found <strong className="font-semibold">{savingsFound.formatted}</strong>
        </span>
        <span aria-hidden="true" className="text-border">
          ·
        </span>
        <span>
          Applied <strong className="font-semibold">{applied.formatted}</strong>
        </span>
        <span aria-hidden="true" className="text-border">
          ·
        </span>
        <span className="text-success">
          Realised (verified on invoices){' '}
          <strong className="font-semibold">{realised.formatted}</strong>
        </span>
      </p>
    </Card>
  );
}
