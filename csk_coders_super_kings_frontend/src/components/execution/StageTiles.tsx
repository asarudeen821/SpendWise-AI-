import type { SavingsStages } from '@/api/execution';
import { cn } from '@/lib/utils';

interface Tile {
  n: number;
  name: string;
  amount: string;
  meaning: string;
  /** Share of what was identified, for the bar. */
  share: number;
  card: string;
  bar: string;
}

function buildTiles(s: SavingsStages): Tile[] {
  const total = Math.max(s.identified.amount, 1);
  const share = (amount: number) => Math.min(100, Math.round((amount / total) * 100));
  const ideas = s.identified.count;
  const changes = s.approved.count;
  return [
    {
      n: 1,
      name: 'Identified',
      amount: s.identified.amountFormatted,
      meaning: `${ideas} ${ideas === 1 ? 'idea' : 'ideas'} found by SpendWise`,
      share: 100,
      card: 'border-border bg-card',
      bar: 'bg-slate-400',
    },
    {
      n: 2,
      name: 'Approved',
      amount: s.approved.amountFormatted,
      meaning: `${changes} ${changes === 1 ? 'change' : 'changes'} approved and turned into tasks`,
      share: share(s.approved.amount),
      card: 'border-indigo-200/70 bg-indigo-50/60',
      bar: 'bg-primary',
    },
    {
      n: 3,
      name: 'Avoided',
      amount: s.avoided.amountFormatted,
      meaning: 'Change made at the vendor. Not yet proven on a bill.',
      share: share(s.avoided.amount),
      card: 'border-amber-200/70 bg-amber-50/60',
      bar: 'bg-warning',
    },
    {
      n: 4,
      name: 'Realised',
      amount: s.realised.amountFormatted,
      meaning: 'Checked and backed by an invoice or credit note.',
      share: share(s.realised.amount),
      card: 'border-emerald-200/70 bg-emerald-50/60',
      bar: 'bg-success',
    },
  ];
}

/** "Savings by stage": four tiles, each a part of the one before it. */
export function StageTiles({ stages }: { stages: SavingsStages }) {
  return (
    <section
      aria-labelledby="stages-title"
      className="rounded-card border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="stages-title" className="font-semibold">
          Savings by stage
        </h2>
        <p className="text-xs text-muted-foreground">Each stage is part of the one before it</p>
      </div>
      <ul className="mt-3 grid grid-cols-1 gap-3 min-[540px]:grid-cols-2 lg:grid-cols-4">
        {buildTiles(stages).map((tile) => (
          <li key={tile.name} className={cn('rounded-control border p-3.5', tile.card)}>
            <p className="text-xs font-medium text-muted-foreground">
              {tile.n} · {tile.name}
            </p>
            <p className="mt-1 font-heading text-2xl font-semibold leading-tight">{tile.amount}</p>
            <div
              role="img"
              aria-label={`${tile.share}% of what was identified`}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-border"
            >
              <div
                className={cn('h-full rounded-full', tile.bar)}
                style={{ width: `${tile.share}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{tile.meaning}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
