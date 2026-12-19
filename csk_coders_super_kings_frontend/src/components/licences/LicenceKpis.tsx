import type { LicencePool } from '@/api/licences';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { cn } from '@/lib/utils';

const n = (value: number) => value.toLocaleString('en-IN');

interface TileProps {
  label: string;
  value: string;
  note: string;
  tone?: 'default' | 'good' | 'bad';
}

function Tile({ label, value, note, tone = 'default' }: TileProps) {
  return (
    <SpotlightCard tile className="grid gap-1 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          'font-heading text-2xl font-semibold leading-tight',
          tone === 'good' && 'text-success',
          tone === 'bad' && 'text-danger',
        )}
      >
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </SpotlightCard>
  );
}

/** Seats paid for, given to someone, used in the last 30 days, and not given to anyone. */
export function LicenceKpis({ kpis }: { kpis: LicencePool['kpis'] }) {
  return (
    <section aria-label="Seat totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile
        label="Seats paid for"
        value={n(kpis.paid)}
        note={`across ${n(kpis.apps)} ${kpis.apps === 1 ? 'app' : 'apps'}`}
      />
      <Tile
        label="Given to someone"
        value={n(kpis.assigned)}
        note={`${kpis.assignedPercent}% of seats`}
      />
      <Tile
        label="Used in last 30 days"
        value={n(kpis.used)}
        note={`${kpis.usedPercent}% of seats`}
        tone="good"
      />
      <Tile
        label="Not given to anyone"
        value={`${n(kpis.unassigned)} ${kpis.unassigned === 1 ? 'seat' : 'seats'}`}
        note={`${kpis.unassignedValueFormatted} a year wasted`}
        tone="bad"
      />
    </section>
  );
}
