import { Card } from '@/components/ui/card';
import type { LicenceListProps } from './LicencesTable';
import { NextStepButton } from './NextStepButton';
import { SeatBar } from './SeatBar';

const n = (value: number) => value.toLocaleString('en-IN');

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-semibold tabular-nums ${tone ?? ''}`}>{value}</dd>
    </div>
  );
}

/** Under 768px the table becomes one card per app. */
export function LicenceCards({
  items,
  slug,
  canManage,
  busy,
  onGive,
  onReduce,
  reduceError,
}: LicenceListProps) {
  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <Card className="grid gap-3 p-4">
            <h3 className="font-semibold">{item.name}</h3>
            <SeatBar item={item} />
            <dl className="grid grid-cols-2 gap-3 min-[420px]:grid-cols-4">
              <Figure label="Paid" value={n(item.paid)} />
              <Figure label="Not used" value={n(item.idle)} tone="text-warning" />
              <Figure label="Not assigned" value={n(item.unassigned)} tone="text-danger" />
              <Figure label="People waiting" value={item.waiting > 0 ? n(item.waiting) : '-'} />
            </dl>
            <NextStepButton
              item={item}
              slug={slug}
              canManage={canManage}
              busy={busy}
              onGive={onGive}
              onReduce={onReduce}
              error={reduceError?.id === item.id ? reduceError.message : null}
            />
          </Card>
        </li>
      ))}
    </ul>
  );
}
