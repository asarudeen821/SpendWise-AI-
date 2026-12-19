import type { LicencePoolItem } from '@/api/licences';
import { Card } from '@/components/ui/card';
import { NextStepButton } from './NextStepButton';
import { SeatBar } from './SeatBar';

const n = (value: number) => value.toLocaleString('en-IN');

export interface LicenceListProps {
  items: LicencePoolItem[];
  slug: string;
  canManage: boolean;
  busy: boolean;
  onGive: (item: LicencePoolItem, count: number) => void;
  onReduce: (item: LicencePoolItem, count: number) => void;
  /** Why the last "Reduce" failed, for that one app. */
  reduceError: { id: string; message: string } | null;
}

const HEAD = 'px-4 py-3 text-left text-xs font-semibold text-muted-foreground';

/** From 768px: one row per app. */
export function LicencesTable({
  items,
  slug,
  canManage,
  busy,
  onGive,
  onReduce,
  reduceError,
}: LicenceListProps) {
  return (
    <Card className="overflow-hidden">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">
          Seats per app: paid, not used, not assigned, people waiting and the best next step
        </caption>
        <thead className="bg-background/70">
          <tr>
            <th scope="col" className={HEAD}>
              App
            </th>
            <th scope="col" className={`${HEAD} w-[26%]`}>
              Seats
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              Paid
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              Not used
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              Not assigned
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              People waiting
            </th>
            <th scope="col" className={HEAD}>
              Best next step
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-t border-border">
              <th scope="row" className="px-4 py-3 text-left font-semibold">
                {item.name}
              </th>
              <td className="px-4 py-3">
                <SeatBar item={item} />
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{n(item.paid)}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums text-warning">
                {n(item.idle)}
              </td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums text-danger">
                {n(item.unassigned)}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">
                {item.waiting > 0 ? n(item.waiting) : <span aria-label="Nobody">-</span>}
              </td>
              <td className="px-4 py-3">
                <NextStepButton
                  item={item}
                  slug={slug}
                  canManage={canManage}
                  busy={busy}
                  onGive={onGive}
                  onReduce={onReduce}
                  error={reduceError?.id === item.id ? reduceError.message : null}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
