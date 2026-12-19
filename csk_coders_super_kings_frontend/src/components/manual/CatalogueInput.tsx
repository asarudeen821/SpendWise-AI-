import { useId, useState } from 'react';
import type { CatalogueApp } from '@/api/manual';
import { Input } from '@/components/ui/input';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useCatalogue } from '@/hooks/useManual';
import { cn } from '@/lib/utils';

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (app: CatalogueApp) => void;
  invalid?: boolean;
  describedBy?: string;
  onBlur: () => void;
  /** Show "Matched to catalogue: …" under the box. */
  showMatch?: boolean;
}

/** An app name box that suggests apps from the catalogue as you type. */
export function CatalogueInput({
  id,
  value,
  onChange,
  onPick,
  invalid,
  describedBy,
  onBlur,
  showMatch,
}: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = useDebouncedValue(value, 250);
  const found = useCatalogue(query);
  const items = open ? (found.data?.items ?? []) : [];
  const exact = (found.data?.items ?? []).find(
    (a) => a.name.toLowerCase() === value.trim().toLowerCase(),
  );

  const pick = (app: CatalogueApp) => {
    onPick(app);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // Let a click on a suggestion land first
          setTimeout(() => setOpen(false), 120);
          onBlur();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && items.length) {
            e.preventDefault();
            setActive((a) => (a + 1) % items.length);
          } else if (e.key === 'ArrowUp' && items.length) {
            e.preventDefault();
            setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
          } else if (e.key === 'Enter' && active >= 0 && items[active]) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {items.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Apps in the catalogue"
          className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-control border border-border bg-card py-1 shadow-lg"
        >
          {items.map((a, i) => (
            <li
              key={a.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(a);
              }}
              className={cn(
                'cursor-pointer px-3 py-2 text-sm',
                i === active ? 'bg-primary/10' : 'hover:bg-slate-50',
              )}
            >
              <span className="font-medium">{a.name}</span>
              <span className="text-muted-foreground"> · {a.vendor}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {showMatch && exact ? (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Matched to catalogue: {exact.name} ({exact.vendor})
        </p>
      ) : null}
    </div>
  );
}
