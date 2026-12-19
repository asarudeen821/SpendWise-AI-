import { FileWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface Props {
  fileName: string;
  /** The API's reason, in plain words. */
  reason: string | null;
  /** Opens the hand-entry form; only for people who may add contracts. */
  onEnterByHand: (() => void) | null;
  onTryAnother: () => void;
}

/** The reading failed: say why, and offer the hand-entry form or another file. */
export function ReadFailed({ fileName, reason, onEnterByHand, onTryAnother }: Props) {
  return (
    <Card className="grid justify-items-start gap-4 p-6" role="alert">
      <span className="grid size-12 place-items-center rounded-full bg-danger-soft text-danger">
        <FileWarning className="size-6" aria-hidden="true" />
      </span>
      <div className="grid gap-1">
        <h2 className="font-heading text-xl font-semibold">We couldn't read this file</h2>
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">{fileName}</span>
          {reason ? `: ${reason}` : '.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {onEnterByHand && (
          <Button type="button" className="h-11" onClick={onEnterByHand}>
            Enter it by hand
          </Button>
        )}
        <Button type="button" variant="outline" className="h-11" onClick={onTryAnother}>
          Try another file
        </Button>
      </div>
    </Card>
  );
}
