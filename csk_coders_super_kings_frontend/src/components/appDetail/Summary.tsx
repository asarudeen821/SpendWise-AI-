import type { SubscriptionDetail } from '@/api/subscriptionDetail';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { Card } from '@/components/ui/card';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';

export function InShort({ app }: { app: SubscriptionDetail }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-[15px]">
        <strong className="font-semibold">In short:</strong> {app.summary}
      </p>
    </Card>
  );
}

function Kpi({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: string;
}) {
  return (
    <SpotlightCard tile className="p-5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className={cn('mt-2 font-heading text-[28px] font-semibold leading-none', tone)}>
        {value}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">{note}</p>
    </SpotlightCard>
  );
}

export function Kpis({ app }: { app: SubscriptionDetail }) {
  const pct = app.seatsPaid > 0 ? Math.round((app.seatsUsed / app.seatsPaid) * 100) : 0;
  const target = Math.round(app.utilisationTarget * 100);
  const perUser = app.seatsUsed > 0 ? Math.round(app.yearlyCost / app.seatsUsed) : null;
  return (
    <>
      <section
        aria-label="Key numbers"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Kpi
          label="Yearly cost"
          value={formatINR(app.yearlyCost)}
          note={`${formatINR(app.pricePerSeat)} per seat`}
        />
        <Kpi
          label="Seats paid"
          value={app.seatsPaid.toLocaleString('en-IN')}
          note={`${app.plan} plan`}
        />
        <Kpi
          label="Seats used in 30 days"
          value={app.seatsUsed.toLocaleString('en-IN')}
          note={`${pct}% of seats · ${pct < target ? 'below' : 'above'} the ${target}% target`}
        />
        <Kpi
          label="Cost per active user"
          value={perUser === null ? '—' : `${formatINR(perUser)} a year each`}
          note={
            perUser === null
              ? 'Nobody opened it in the last 30 days'
              : 'Yearly cost divided by people using it'
          }
        />
      </section>
      <section aria-label="Spend and savings" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Kpi
          label="Paid so far this year"
          value={formatINR(app.paidSoFar.amount)}
          note={`${app.paidSoFar.invoices} invoices since ${app.paidSoFar.since}`}
        />
        <Kpi
          label="You could save"
          value={`${formatINR(app.saving.amount)} a year`}
          note={`${app.saving.changes} ${app.saving.changes === 1 ? 'change' : 'changes'} suggested`}
          tone="text-success"
        />
      </section>
    </>
  );
}
