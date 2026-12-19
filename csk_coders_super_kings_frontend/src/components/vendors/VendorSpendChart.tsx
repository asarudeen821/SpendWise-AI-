import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis } from 'recharts';
import { BarTopLabel } from '@/components/design/BarTopLabel';
import type { SpendPoint } from '@/api/vendors';

/** "Spend over 4 years": one bar per year, the amount written above it. */
export function VendorSpendChart({
  points,
  title = 'Spend over 4 years',
}: {
  points: SpendPoint[];
  title?: string;
}) {
  const data = points.map((p) => ({
    label: p.label,
    value: p.amount.value,
    text: p.amount.formatted,
  }));
  const hasSpend = data.some((d) => d.value > 0);

  return (
    <section aria-labelledby="vendor-spend-title">
      <h3 id="vendor-spend-title" className="text-sm font-semibold">
        {title}
      </h3>
      {hasSpend ? (
        <>
          <div className="mt-2 h-[150px]" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 22, right: 8, bottom: 0, left: 8 }}
                barCategoryGap="30%"
              >
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: 'var(--border)' }}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                />
                <Bar
                  dataKey="value"
                  fill="var(--primary)"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                >
                  <LabelList dataKey="text" content={BarTopLabel} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {/* The same figures for screen readers */}
          <ul className="sr-only">
            {data.map((d) => (
              <li key={d.label}>
                {d.label}: {d.text}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No invoices from this vendor yet.</p>
      )}
    </section>
  );
}
