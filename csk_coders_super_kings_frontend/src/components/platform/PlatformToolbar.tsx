import { Search } from 'lucide-react';
import type { PlatformCompanyStatus, PlatformStatusCounts } from '@/api/platform';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const STATUS_CHIPS: {
  value: PlatformCompanyStatus | null;
  label: string;
  count: keyof PlatformStatusCounts;
}[] = [
  { value: null, label: 'All', count: 'all' },
  { value: 'ACTIVE', label: 'Active', count: 'active' },
  { value: 'TRIAL', label: 'Trial', count: 'trial' },
  { value: 'PAUSED', label: 'Paused', count: 'paused' },
];

interface ToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  status: PlatformCompanyStatus | null;
  onStatus: (value: PlatformCompanyStatus | null) => void;
  counts: PlatformStatusCounts | undefined;
}

/** Search (company name or slug) and the status chips with their counts. */
export function PlatformToolbar({ search, onSearch, status, onStatus, counts }: ToolbarProps) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="relative w-full md:max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6B5F60]"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search companies"
          placeholder="Search by company name or slug"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="h-11 bg-white pl-9"
        />
      </div>
      <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
        {STATUS_CHIPS.map((chip) => {
          const active = chip.value === status;
          return (
            <button
              key={chip.label}
              type="button"
              aria-pressed={active}
              onClick={() => onStatus(chip.value)}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E4848] focus-visible:ring-offset-2',
                active
                  ? 'border-[#6E4848] bg-[#6E4848] text-white'
                  : 'border-[#ECE4E2] bg-white text-[#20212B] hover:bg-slate-50',
              )}
            >
              {chip.label}{' '}
              {counts && (
                <span className={cn('tabular-nums', active ? 'text-white/80' : 'text-[#6B5F60]')}>
                  {counts[chip.count].toLocaleString('en-IN')}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
