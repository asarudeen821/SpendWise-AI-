import type { ActivityItem } from '@/api/subscriptionDetail';
import { Card } from '@/components/ui/card';
import { formatDate } from '@/lib/formatDate';

export function ActivityCard({ items }: { items: ActivityItem[] }) {
  return (
    <Card className="p-5">
      <h2 className="font-heading text-lg font-semibold">What has happened</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing yet. Changes to this app will show up here.
        </p>
      ) : (
        <ol className="mt-3 grid gap-3">
          {items.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-0.5 border-l-2 border-primary/30 pl-3 text-sm"
            >
              <span>{a.text}</span>
              <span className="text-xs text-muted-foreground">
                {formatDate(a.at)} · {a.by}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
