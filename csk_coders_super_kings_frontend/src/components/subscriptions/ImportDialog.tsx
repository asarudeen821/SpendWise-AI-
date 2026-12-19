import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  commitImport,
  downloadTemplate,
  previewSubscriptions,
  type ImportPreview,
} from '@/api/imports';
import { ImportPreview as PreviewTable } from '@/components/onboarding/ImportPreview';
import { errorText } from '@/components/onboarding/helpers';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSession } from '@/hooks/useSession';
import { subscriptionKeys } from '@/hooks/useSubscriptions';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const link =
  'rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * "Import from spreadsheet": the file goes to the import pipeline, which checks it and sends back
 * every row with what is wrong; nothing is saved until Import is pressed, and rows with a problem are left out.
 */
export function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { companyId } = useSession();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);

  const reset = () => {
    setPreview(null);
    setSkipped([]);
    setFileError(null);
    if (input.current) input.current.value = '';
  };

  const check = useMutation({
    mutationFn: previewSubscriptions,
    onSuccess: (p) => {
      setPreview(p);
      setSkipped([]);
    },
    onError: (e) => setFileError(errorText(e, "We couldn't read that file. Try again.")),
  });

  const commit = useMutation({
    mutationFn: (p: ImportPreview) =>
      // Rows with a problem are never saved
      commitImport(p.importId, [
        ...new Set([...skipped, ...p.rows.filter((r) => r.problem).map((r) => r.row)]),
      ]),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: subscriptionKeys.all(companyId) });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success(`${added} ${added === 1 ? 'app was' : 'apps were'} imported`);
      reset();
      onOpenChange(false);
    },
  });

  const onFile = (file: File | undefined) => {
    setPreview(null);
    setFileError(null);
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name))
      return setFileError('Choose a CSV or Excel file (.csv or .xlsx).');
    if (file.size > MAX_IMPORT_BYTES)
      return setFileError('That file is over 5 MB. Split it and import in parts.');
    check.mutate(file);
  };

  const busy = check.isPending || commit.isPending;
  const problems = preview ? preview.rows.filter((r) => r.problem).length : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-[680px]">
        <DialogTitle className="font-heading text-xl font-semibold">
          Import from spreadsheet
        </DialogTitle>
        <DialogDescription className="mt-1 text-muted-foreground">
          Upload a CSV or Excel file with one app per row. We check it first and show every row that
          needs a fix.{' '}
          <button
            type="button"
            className={link}
            onClick={() =>
              void downloadTemplate('subscriptions').catch(() =>
                toast.error("We couldn't download the template. Try again."),
              )
            }
          >
            Download the template
          </button>
        </DialogDescription>

        <div className="mt-4 grid gap-2">
          <label htmlFor="import-file" className="text-sm font-semibold">
            CSV or Excel file
          </label>
          <input
            ref={input}
            id="import-file"
            type="file"
            accept=".csv,.xlsx,text/csv"
            disabled={busy}
            onChange={(e) => onFile(e.target.files?.[0])}
            aria-describedby={fileError ? 'import-file-error' : undefined}
            className="block w-full text-sm file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-border file:bg-card file:px-3 file:text-sm file:font-medium hover:file:bg-background"
          />
          {check.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              Checking your file…
            </p>
          )}
          {fileError && (
            <p id="import-file-error" role="alert" className="text-sm font-medium text-danger">
              {fileError}
            </p>
          )}
        </div>

        {preview && (
          <div className="mt-4 max-h-[50vh] overflow-y-auto">
            <PreviewTable
              preview={preview}
              skipRows={skipped}
              onSkipRow={(row) => setSkipped((s) => [...s, row])}
              onUndoSkip={(row) => setSkipped((s) => s.filter((r) => r !== row))}
              onReplace={() => input.current?.click()}
            />
            {problems > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Rows with a problem are left out. Fix them in your file and upload it again to add
                them.
              </p>
            )}
          </div>
        )}

        {commit.isError && (
          <p
            role="alert"
            className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
          >
            {errorText(
              commit.error,
              "We couldn't import the file. Check your connection and try again.",
            )}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button variant="outline" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            disabled={!preview || preview.readyCount === 0 || busy}
            onClick={() => preview && commit.mutate(preview)}
          >
            {commit.isPending ? (
              <>
                <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Importing…
              </>
            ) : (
              `Import ${preview?.readyCount ?? 0} ${preview?.readyCount === 1 ? 'app' : 'apps'}`
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
