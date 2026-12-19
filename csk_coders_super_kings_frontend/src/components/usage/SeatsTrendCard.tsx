import {
  Area,
  Bar,
  ComposedChart,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarTopLabel } from '@/components/design/BarTopLabel';
import type { UsagePeriod, UsagePoint, UsageTrend } from '@/api/usage';
import { ChartCard } from './ChartCard';

export const PERIOD_TITLE: Record<UsagePeriod, string> = {
  '30d': 'the last 30 days',
  '90d': 'the last 90 days',
  '6m': 'the last 6 months',
  '12m': 'the last 12 months',
};

const n = (v: number) => v.toLocaleString('en-IN');

function TipBox({ active, payload }: { active?: boolean; payload?: { payload: UsagePoint }[] }) {
  const p = active ? payload?.[0]?.payload : undefined;
  if (!p) return null;
  return (
    <div className="rounded-control border bg-card px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold">{p.label}</p>
      <p>
        {p.seatsUsedPct}% in use · {n(p.activeSeats)} of {n(p.paidSeats)} seats
      </p>
    </div>
  );
}

/** "Seats in use, the last 6 months": bars by month, a line by day, with the dashed target. */
export function SeatsTrendCard({
  period,
  trend,
  loading,
  error,
  onRetry,
  busy,
}: {
  period: UsagePeriod;
  trend: UsageTrend | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  busy?: boolean;
}) {
  const target = trend?.target ?? 85;
  const points = trend?.points ?? [];
  const monthly = trend?.granularity !== 'day';
  const top = Math.max(100, ...points.map((p) => p.seatsUsedPct));
  const data = points.map((p) => ({ ...p, text: `${p.seatsUsedPct}%` }));

  return (
    <ChartCard
      title={`Seats in use, ${PERIOD_TITLE[period]}`}
      legend={
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <svg width="20" height="2" aria-hidden="true">
            <line
              x1="0"
              y1="1"
              x2="20"
              y2="1"
              stroke="var(--success)"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
          </svg>
          Target {target}%
        </span>
      }
      caption={trend?.caption}
      loading={loading}
      error={error ? "We couldn't load seats in use." : null}
      onRetry={onRetry}
      busy={busy}
      rows={points}
      rowKey={(p) => p.date}
      columns={[
        { header: monthly ? 'Month' : 'Day', cell: (p) => p.label },
        { header: 'Seats in use', cell: (p) => `${p.seatsUsedPct}%`, numeric: true },
        { header: 'Seats used', cell: (p) => n(p.activeSeats), numeric: true },
        { header: 'Seats paid for', cell: (p) => n(p.paidSeats), numeric: true },
      ]}
    >
      <div
        className="h-[220px]"
        aria-hidden="true"
        data-testid={monthly ? 'trend-bars' : 'trend-area'}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 22, right: 8, bottom: 0, left: 0 }}
            barCategoryGap="28%"
          >
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              interval={monthly ? 0 : 'preserveStartEnd'}
              minTickGap={16}
            />
            <YAxis hide domain={[0, top]} />
            {/* Drawn first, so the bars and their labels sit over the target line */}
            <ReferenceLine
              y={target}
              stroke="var(--success)"
              strokeWidth={2}
              strokeDasharray="6 4"
              ifOverflow="extendDomain"
            />
            <Tooltip content={<TipBox />} cursor={{ fill: 'var(--primary)', fillOpacity: 0.06 }} />
            {monthly ? (
              <Bar
                dataKey="seatsUsedPct"
                fill="var(--primary)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              >
                <LabelList dataKey="text" content={BarTopLabel} />
              </Bar>
            ) : (
              <Area
                type="monotone"
                dataKey="seatsUsedPct"
                stroke="var(--primary)"
                strokeWidth={2}
                fill="var(--primary)"
                fillOpacity={0.12}
                isAnimationActive={false}
                activeDot={{ r: 4 }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="sr-only">
        {points.map((p) => `${p.label}: ${p.seatsUsedPct}%`).join(', ')}. Target {target}%.
      </p>
    </ChartCard>
  );
}
