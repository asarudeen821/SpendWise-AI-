import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';

export interface SavedContract {
  contractId: string;
  appName: string;
  appId: string | null;
  endDate?: string;
  noticeDate?: string;
  valuePerYear?: number;
}

interface Props {
  slug: string;
  saved: SavedContract;
  onAnother: () => void;
}

/** Step 4: where the contract went, and the next places to look. */
export function SavedStep({ slug, saved, onAnother }: Props) {
  const facts = [
    saved.endDate ? `Ends ${formatDate(saved.endDate)}` : null,
    saved.noticeDate ? `last day to change ${formatDate(saved.noticeDate)}` : null,
    saved.valuePerYear !== undefined ? `${formatINR(saved.valuePerYear)} a year` : null,
  ].filter(Boolean);
  return (
    <Card className="grid justify-items-start gap-4 p-6">
      <span className="grid size-12 place-items-center rounded-full bg-success/10 text-success">
        <CheckCircle2 className="size-6" aria-hidden="true" />
      </span>
      <div className="grid gap-1">
        <h2 className="font-heading text-xl font-semibold">Contract saved to {saved.appName}</h2>
        {facts.length > 0 && <p className="text-muted-foreground">{facts.join(' · ')}</p>}
        <p className="text-sm text-muted-foreground">
          The renewal date and price are updated on the subscription, and reminders are set before
          the last day to change.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="h-11">
          <Link
            to={paths.companyPage(
              slug,
              `contracts?contract=${encodeURIComponent(saved.contractId)}`,
            )}
          >
            Open contract
          </Link>
        </Button>
        {saved.appId && (
          <Button asChild variant="outline" className="h-11">
            <Link to={paths.companyPage(slug, `renewals?app=${encodeURIComponent(saved.appId)}`)}>
              See renewal
            </Link>
          </Button>
        )}
        <Button type="button" variant="outline" className="h-11" onClick={onAnother}>
          Read another contract
        </Button>
      </div>
    </Card>
  );
}
