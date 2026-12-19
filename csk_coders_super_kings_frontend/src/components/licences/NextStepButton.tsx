import { Link } from 'react-router-dom';
import type { LicencePoolItem } from '@/api/licences';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';

const num = (count: number) => count.toLocaleString('en-IN');
const seats = (count: number) => `${num(count)} ${count === 1 ? 'seat' : 'seats'}`;

/** The words on the "Best next step" button. */
export function nextStepLabel({ bestNextStep: { kind, count } }: LicencePoolItem): string | null {
  switch (kind) {
    case 'GIVE_TO_WAITING':
      return `Give ${seats(count)} to ${count === 1 ? 'the person' : 'people'} waiting`;
    case 'REDUCE_UNASSIGNED':
      return `Reduce by ${num(count)} unassigned ${count === 1 ? 'seat' : 'seats'}`;
    case 'SEE_IDLE':
      return 'See unused seats';
    default:
      return null;
  }
}

interface NextStepButtonProps {
  item: LicencePoolItem;
  slug: string;
  /** Can this person give seats or add reduce ideas? Others only see "See unused seats". */
  canManage: boolean;
  /** A request is running; the buttons wait for it. */
  busy: boolean;
  onGive: (item: LicencePoolItem, count: number) => void;
  onReduce: (item: LicencePoolItem, count: number) => void;
  /** Why the last try failed for this app, shown under the button. */
  error?: string | null;
}

/**
 * One button per app. Actions this person's role cannot take are left out, not greyed out.
 * "Give" is the strong button because reusing a seat beats buying a new one.
 */
export function NextStepButton({
  item,
  slug,
  canManage,
  busy,
  onGive,
  onReduce,
  error = null,
}: NextStepButtonProps) {
  const label = nextStepLabel(item);
  const { kind, count } = item.bestNextStep;
  if (!label) return <span className="text-muted-foreground">No action needed</span>;

  if (kind === 'SEE_IDLE') {
    return (
      <Button asChild variant="outline" size="sm" className="w-full md:w-auto">
        <Link to={paths.companyPage(slug, `applications/${item.id}`)}>{label}</Link>
      </Button>
    );
  }
  if (!canManage) return <span className="text-muted-foreground">Needs an admin</span>;

  const give = kind === 'GIVE_TO_WAITING';
  const errorId = `next-step-error-${item.id}`;
  return (
    <div className="grid justify-items-stretch gap-1.5 md:justify-items-start">
      <Button
        type="button"
        size="sm"
        variant={give ? 'default' : 'outline'}
        disabled={busy}
        aria-describedby={error ? errorId : undefined}
        onClick={() => (give ? onGive(item, count) : onReduce(item, count))}
        className="w-full md:w-auto"
      >
        {label}
      </Button>
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
