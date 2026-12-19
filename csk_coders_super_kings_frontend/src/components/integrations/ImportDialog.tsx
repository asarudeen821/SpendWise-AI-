import { CheckCircle2, FileUp, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ImportSummary } from '@/api/integrations';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useCommitUpload, usePreviewUpload } from '@/hooks/useIntegrations';
import { errorMessage } from '@/lib/errorMessage';
import { DATA_FILE_MAX_BYTES, TEMPLATES, type TemplateKind } from '@/lib/onboardingOptions';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the file is about, and the system it belongs to (so its "last file" date moves). */
  kind: TemplateKind;
  source?: string;
  sourceName?: string;
  onKindChange?: (kind: TemplateKind) => void;
}

const fileProblem = (file: File): string | null => {
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'Choose a CSV or Excel file (.csv or .xlsx).';
  if (file.size > DATA_FILE_MAX_BYTES)
    return 'That file is over 5 MB. Split it and upload the parts.';
  return null;
};

/** Upload → "rows read, columns matched, N emails need a match" → "Import N good rows". */
export function ImportDialog({
  open,
  onOpenChange,
  kind,
  source,
  sourceName,
  onKindChange,
}: Props) {
  const preview = usePreviewUpload();
  const commit = useCommitUpload();
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const choose = (file: File | undefined) => {
    if (!file) return;
    const bad = fileProblem(file);
    setProblem(bad);
    setSummary(null);
    if (bad) return;
    preview.mutate(
      { kind, file, source },
      {
        onSuccess: setSummary,
        onError: (e) => setProblem(errorMessage(e, 'We could not read that file. Try again.')),
      },
    );
  };

  const title = TEMPLATES.find((t) => t.kind === kind)?.title ?? 'file';

  const doImport = () => {
    if (!summary) return;
    commit.mutate(summary.importId, {
      onSuccess: (r) => {
        toast.success(`Imported ${r.added} good ${r.added === 1 ? 'row' : 'rows'}`);
        onOpenChange(false);
      },
      onError: (e) => setProblem(errorMessage(e, 'We could not import those rows. Try again.')),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogTitle className="font-heading text-lg font-semibold">
          {sourceName ? `Upload a file for ${sourceName}` : 'Import CSV or Excel'}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          We check the file first. Nothing is saved until you press Import.
        </DialogDescription>

        {!sourceName && onKindChange ? (
          <label className="mt-4 grid gap-1 text-sm font-medium">
            What is in the file?
            <select
              className="h-10 rounded-control border border-input bg-card px-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={kind}
              onChange={(e) => {
                onKindChange(e.target.value as TemplateKind);
                setSummary(null);
              }}
            >
              {TEMPLATES.map((t) => (
                <option key={t.kind} value={t.kind}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <input
          ref={input}
          type="file"
          accept=".csv,.xlsx"
          className="sr-only"
          aria-label={`Choose a ${title.toLowerCase()} file`}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <Button
          type="button"
          variant="outline"
          className="mt-4 w-full justify-center border-dashed py-6"
          disabled={preview.isPending || commit.isPending}
          onClick={() => input.current?.click()}
        >
          {preview.isPending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <FileUp aria-hidden="true" />
          )}
          {preview.isPending
            ? 'Reading your file…'
            : summary
              ? 'Choose a different file'
              : 'Choose a file'}
        </Button>

        {problem ? (
          <p
            role="alert"
            className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
          >
            {problem}
          </p>
        ) : null}

        {summary?.blocked ? (
          <p
            role="alert"
            className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
          >
            {summary.blocked}
          </p>
        ) : null}

        {summary && !summary.blocked ? (
          <div className="mt-4 rounded-control border border-border p-3" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              {summary.fileName}
            </p>
            <ul className="mt-2 grid gap-1 text-sm">
              <li>
                <strong>{summary.rowsRead}</strong> rows read
              </li>
              {summary.columnsMatched !== null && summary.columnsTotal !== null ? (
                <li>
                  <strong>
                    {summary.columnsMatched} of {summary.columnsTotal}
                  </strong>{' '}
                  columns matched
                </li>
              ) : null}
              <li>
                <strong>{summary.emailsToMatch}</strong>{' '}
                {summary.emailsToMatch === 1 ? 'email needs' : 'emails need'} a match
              </li>
            </ul>
            {summary.emailsToMatch > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Rows with an email we do not know are left out. You can add those people later and
                upload again.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!summary || summary.goodRows === 0 || commit.isPending}
            onClick={doImport}
          >
            {commit.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {summary
              ? `Import ${summary.goodRows} good ${summary.goodRows === 1 ? 'row' : 'rows'}`
              : 'Import good rows'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
