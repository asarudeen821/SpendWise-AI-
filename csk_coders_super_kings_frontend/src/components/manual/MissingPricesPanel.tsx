import { useState } from 'react';
import { toast } from 'sonner';
import type { MissingPrice } from '@/api/manual';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useSavePrices } from '@/hooks/useManual';
import { formatDate } from '@/lib/formatDate';
import { errorMessage } from '@/lib/errorMessage';

interface RowState {
  price: string;
  cycle: 'monthly' | 'yearly';
}

const isPrice = (s: string) => s.trim() !== '' && Number(s.replace(/,/g, '')) > 0;

/** Amber panel: subscriptions with no price. Rows left blank stay in the list. */
export function MissingPricesPanel({ items }: { items: MissingPrice[] }) {
  const save = useSavePrices();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);

  const get = (i: MissingPrice): RowState => rows[i.id] ?? { price: '', cycle: i.billingCycle };
  const set = (i: MissingPrice, patch: Partial<RowState>) => {
    setRows((r) => ({ ...r, [i.id]: { ...get(i), ...patch } }));
    setErrors((e) => ({ ...e, [i.id]: '' }));
  };

  const onSave = () => {
    const next: Record<string, string> = {};
    const entries = items.flatMap((i) => {
      const r = get(i);
      if (r.price.trim() === '') return [];
      if (!isPrice(r.price)) {
        next[i.id] = 'Enter a price more than 0';
        return [];
      }
      return [{ id: i.id, pricePerSeat: Number(r.price.replace(/,/g, '')), billingCycle: r.cycle }];
    });
    setErrors(next);
    setProblem(null);
    if (Object.keys(next).length > 0) return;
    if (entries.length === 0)
      return setProblem('Enter at least one price. Rows left blank stay in this list.');
    save.mutate(entries, {
      onSuccess: (r) => {
        setRows({});
        toast.success(
          `${r.saved} ${r.saved === 1 ? 'price' : 'prices'} saved. Savings will refresh in about a minute.`,
        );
      },
      onError: (e) => setProblem(errorMessage(e, 'We could not save the prices. Try again.')),
    });
  };

  const n = items.length;
  return (
    <section
      aria-labelledby="missing-title"
      className="rounded-card border border-warning/40 bg-warning/10 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="missing-title" className="font-heading text-base font-semibold text-[#7C2D12]">
            {n} {n === 1 ? 'subscription has' : 'subscriptions have'} no price
          </h3>
          <p className="text-sm text-[#7C2D12]/80">
            Savings for these apps are skipped until you add a price.
          </p>
        </div>
        <Button type="button" onClick={onSave} disabled={save.isPending}>
          Save prices
        </Button>
      </div>

      {/* A table from 768px up, cards below it */}
      <div className="mt-4 hidden overflow-hidden rounded-control border border-border bg-card md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2">
                App
              </th>
              <th scope="col" className="px-4 py-2">
                Seats
              </th>
              <th scope="col" className="px-4 py-2">
                Renews
              </th>
              <th scope="col" className="px-4 py-2">
                Price per seat (₹)
              </th>
              <th scope="col" className="px-4 py-2">
                Billing
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-t border-border align-top">
                <th scope="row" className="px-4 py-3 text-left font-semibold">
                  {i.app}
                </th>
                <td className="px-4 py-3 tabular-nums">{i.seats}</td>
                <td className="px-4 py-3">{i.renewsOn ? formatDate(i.renewsOn) : '—'}</td>
                <td className="px-4 py-3">
                  <PriceBox
                    item={i}
                    state={get(i)}
                    error={errors[i.id]}
                    onChange={(p) => set(i, p)}
                  />
                </td>
                <td className="px-4 py-3">
                  <CycleBox item={i} state={get(i)} onChange={(p) => set(i, p)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-4 grid gap-3 md:hidden">
        {items.map((i) => (
          <li key={i.id} className="rounded-control border border-border bg-card p-3">
            <p className="font-semibold">{i.app}</p>
            <p className="text-xs text-muted-foreground">
              {i.seats} seats · Renews {i.renewsOn ? formatDate(i.renewsOn) : '—'}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <PriceBox item={i} state={get(i)} error={errors[i.id]} onChange={(p) => set(i, p)} />
              <CycleBox item={i} state={get(i)} onChange={(p) => set(i, p)} />
            </div>
          </li>
        ))}
      </ul>

      {problem ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {problem}
        </p>
      ) : null}
    </section>
  );
}

function PriceBox({
  item,
  state,
  error,
  onChange,
}: {
  item: MissingPrice;
  state: RowState;
  error?: string;
  onChange: (p: Partial<RowState>) => void;
}) {
  const id = `price-${item.id}`;
  return (
    <div className="grid gap-1">
      <Input
        id={id}
        inputMode="decimal"
        placeholder="Enter price"
        aria-label={`Price per seat for ${item.app}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        value={state.price}
        onChange={(e) => onChange({ price: e.target.value })}
      />
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CycleBox({
  item,
  state,
  onChange,
}: {
  item: MissingPrice;
  state: RowState;
  onChange: (p: Partial<RowState>) => void;
}) {
  return (
    <NativeSelect
      aria-label={`Billing for ${item.app}`}
      value={state.cycle}
      onChange={(e) => onChange({ cycle: e.target.value as RowState['cycle'] })}
    >
      <option value="monthly">Monthly</option>
      <option value="yearly">Yearly</option>
    </NativeSelect>
  );
}
