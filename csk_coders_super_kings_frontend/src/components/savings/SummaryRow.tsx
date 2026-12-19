import type { IdeasResponse, IdeaType } from '@/api/recommendations';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';
import { TYPE_HELP, TYPE_LABEL, TYPE_ORDER } from './labels';

interface Props {
  summary: IdeasResponse['summary'];
  active: IdeaType | undefined;
  onPick: (type: IdeaType | undefined) => void;
}

export function SummaryRow({ summary, active, onPick }: Props) {
  return (
    <section
      aria-label="Savings by kind"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      <div className="sw-fade rounded-2xl bg-[#20212B] p-5 text-white lg:row-span-1">
        <p className="text-xs font-medium text-white/80">Total you could save</p>
        <p className="mt-2 font-heading text-[30px] font-semibold leading-tight">
          {formatINR(summary.total)} a year
        </p>
      </div>
      {TYPE_ORDER.map((t) => {
        const { count, amount } = summary.byType[t];
        const on = active === t;
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? undefined : t)}
            className={cn(
              'rounded-card border bg-card p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-background',
            )}
          >
            <span className="text-xs text-muted-foreground">
              {TYPE_LABEL[t]} · {count} {count === 1 ? 'idea' : 'ideas'}
            </span>
            <span className="mt-1.5 block font-heading text-xl font-semibold">
              {formatINR(amount)}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">{TYPE_HELP[t]}</span>
          </button>
        );
      })}
    </section>
  );
}
