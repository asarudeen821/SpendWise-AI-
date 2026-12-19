import { FileText, Sparkles, Upload } from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';
import { checkContractFile, READABLE_ACCEPT } from '@/components/contracts/contractFormat';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  onFile: (file: File) => void;
  onSample: () => void;
  /** A request is on its way: both buttons wait. */
  busy: boolean;
  /** What the server said about the last file (400 / 413), shown in place. */
  serverError: string | null;
}

/**
 * Step 1: drop a contract here or choose one, or try the sample. Files of the wrong type or over 20 MB are
 * explained in place and never sent. The button opens the file chooser, so it works from the keyboard.
 */
export function ReaderDropZone({ onFile, onSample, busy, serverError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const shown = error ?? serverError;

  const take = (file: File | undefined) => {
    if (!file) return;
    const problem = checkContractFile(file);
    setError(problem);
    if (!problem) onFile(file);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (!busy) take(e.dataTransfer.files[0]);
  };

  return (
    <div className="grid gap-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'grid justify-items-center gap-3 rounded-card border-2 border-dashed bg-card px-4 py-10 text-center transition-colors',
          over ? 'border-primary bg-primary/5' : 'border-border',
          shown && 'border-danger/60',
        )}
      >
        <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
          <FileText className="size-6" aria-hidden="true" />
        </span>
        <div className="grid gap-1">
          <p className="font-heading text-lg font-semibold">Drop a contract or order form here</p>
          <p id={`${id}-hint`} className="text-muted-foreground">
            PDF, Word or a scanned image, up to 20 MB
          </p>
          <p className="text-xs text-muted-foreground">
            When an AI model is set up, the text is sent to it (Google Gemini or Groq) to find the
            terms. Otherwise it's read by pattern matching on our server.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            className="h-11"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Upload aria-hidden="true" /> Choose a file
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={busy}
            onClick={onSample}
          >
            <Sparkles aria-hidden="true" /> Try a sample contract
          </Button>
        </div>
        <input
          ref={input}
          id={`${id}-input`}
          type="file"
          accept={READABLE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label="Contract file"
          aria-describedby={shown ? `${id}-error` : `${id}-hint`}
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = ''; // the same file can be chosen again
          }}
        />
      </div>
      {shown && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger">
          {shown}
        </p>
      )}
    </div>
  );
}
