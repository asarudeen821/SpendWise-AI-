import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import type { UsageResponse } from '@/api/subscriptionDetail';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Shape = 'line' | 'bars';
const SHAPES: { id: Shape; label: string }[] = [
  { id: 'line', label: 'Line' },
  { id: 'bars', label: 'Bars' },
];

export function UsageChart({ usage, appName }: { usage: UsageResponse; appName: string }) {
  const [asTable, setAsTable] = useState(false);
  const [shape, setShape] = useState<Shape>('bars');
  const first = appName.split(' ')[0] ?? appName;
  const summary = `People using ${first} each month: ${usage.months.map((m) => `${m.label} ${m.active}`).join(', ')}. ${usage.seatsPaid} seats paid.`;
  const top =
    Math.ceil((Math.max(usage.seatsPaid, ...usage.months.map((m) => m.active)) + 10) / 20) * 20;
  const margin = { top: 20, right: 8, bottom: 0, left: -20 };
  const seatsLine = (
    <ReferenceLine
      y={usage.seatsPaid}
      stroke="#7A6864"
      strokeDasharray="4 4"
      label={{
        value: `${usage.seatsPaid} seats paid`,
        position: 'insideTopRight',
        fontSize: 12,
        fill: '#7A6864',
      }}
    />
  );

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">People using {first} each month</h2>
        <div className="flex flex-wrap items-center gap-2">
          {!asTable && (
            <div
              role="group"
              aria-label="Chart type"
              className="flex overflow-hidden rounded-control border border-input"
            >
              {SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={shape === s.id}
                  onClick={() => setShape(s.id)}
                  className={cn(
                    'h-10 px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    shape === s.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card hover:bg-background',
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
          >
            {asTable ? 'View as chart' : 'View as table'}
          </Button>
        </div>
      </div>
      {asTable ? (
        <table className="mt-4 w-full text-sm">
          <caption className="sr-only">{summary}</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="py-2 font-semibold">
                Month
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                People using {first}
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                Seats paid
              </th>
            </tr>
          </thead>
          <tbody>
            {usage.months.map((m) => (
              <tr key={m.month} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-2 text-left font-medium">
                  {m.label}
                </th>
                <td className="py-2 text-right tabular-nums">{m.active}</td>
                <td className="py-2 text-right tabular-nums">{usage.seatsPaid}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div role="img" aria-label={summary} data-shape={shape} className="mt-4 h-56">
          <ResponsiveContainer width="100%" height="100%">
            {shape === 'bars' ? (
              <BarChart data={usage.months} margin={margin}>
                <CartesianGrid vertical={false} stroke="#E9DFDC" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                  fontSize={11}
                />
                <YAxis domain={[0, top]} tickLine={false} axisLine={false} />
                {seatsLine}
                <Bar
                  dataKey="active"
                  fill="#6E4848"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                >
                  <LabelList dataKey="active" position="top" fontSize={11} />
                </Bar>
              </BarChart>
            ) : (
              <LineChart data={usage.months} margin={margin}>
                <CartesianGrid vertical={false} stroke="#E9DFDC" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                  fontSize={11}
                />
                <YAxis domain={[0, top]} tickLine={false} axisLine={false} />
                {seatsLine}
                <Line
                  type="monotone"
                  dataKey="active"
                  stroke="#6E4848"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#6E4848' }}
                  isAnimationActive={false}
                >
                  <LabelList dataKey="active" position="top" fontSize={11} />
                </Line>
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
