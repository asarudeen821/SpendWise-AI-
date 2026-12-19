import { useState } from 'react';
import { Check, Loader2, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface FileDropZoneProps {
  onFile: (file: File) => void;
  /** Opens the file picker. Keyboard users use this instead of dragging. */
  onChoose: () => void;
  /** Name of the file being checked, while the check runs. */
  checking: string | null;
  describedBy?: string;
}

/** "Drop your subscriptions CSV here", or choose a file. */
export function FileDropZone({ onFile, onChoose, checking, describedBy }: FileDropZoneProps) {
  const [over, setOver] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !checking) onFile(file);
      }}
      className={cn(
        'grid place-items-center gap-2 rounded-3xl border-2 border-dashed bg-card px-4 py-10 text-center transition-colors motion-reduce:transition-none sm:py-12',
        over ? 'border-primary bg-primary/5' : 'border-primary/30',
      )}
    >
      {checking ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          Checking {checking}…
        </p>
      ) : (
        <>
          <span className="grid size-14 place-items-center rounded-2xl bg-primary/10">
            <UploadCloud className="size-7 text-primary" aria-hidden="true" />
          </span>
          <p className="mt-1 text-xl font-semibold">Drop your subscriptions CSV here</p>
          <p className="text-sm text-muted-foreground">
            or{' '}
            <Button
              type="button"
              variant="link"
              size="link"
              className="text-sm"
              onClick={onChoose}
              aria-describedby={describedBy}
            >
              choose a file
            </Button>{' '}
            · We check it before anything is saved
          </p>
          <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-sm text-muted-foreground">
            {['Columns auto-matched', 'Preview before saving', 'Errors flagged row by row'].map(
              (point) => (
                <li key={point} className="flex items-center gap-1.5">
                  <Check className="size-4 text-success" strokeWidth={3} aria-hidden="true" />
                  {point}
                </li>
              ),
            )}
          </ul>
        </>
      )}
    </div>
  );
}
