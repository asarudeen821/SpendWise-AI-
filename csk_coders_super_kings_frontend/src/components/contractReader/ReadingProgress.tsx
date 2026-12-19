import { Loader2 } from 'lucide-react';
import type { ExtractJob } from '@/api/contractReader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { progressText, progressValue } from './readerFormat';

interface Props {
  fileName: string;
  job: Pick<ExtractJob, 'status' | 'stage' | 'page' | 'pages'>;
  onCancel: () => void;
}

/** Step 2: what the reading is doing now, a progress bar, and Cancel. */
export function ReadingProgress({ fileName, job, onCancel }: Props) {
  const value = progressValue(job);
  const text = progressText(job);
  return (
    <Card className="grid gap-4 p-6">
      <div className="flex items-start gap-3">
        <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{fileName}</p>
          <p className="text-muted-foreground" role="status" aria-live="polite">
            {text}
          </p>
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Reading the contract"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${value}%` }}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        This takes a few seconds. You can leave this page: the reading keeps going and shows up
        under Read recently.
      </p>
      <div>
        <Button type="button" variant="outline" className="h-11" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
