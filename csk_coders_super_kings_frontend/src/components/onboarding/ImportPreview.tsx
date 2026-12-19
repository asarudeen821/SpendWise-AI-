import { CheckCircle2, XCircle } from 'lucide-react';
import type { ImportPreview as Preview, ImportRow } from '@/api/imports';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';
import { needsFixCount } from './helpers';

interface ImportPreviewProps {
  preview: Preview;
  skipRows: number[];
  onSkipRow: (row: number) => void;
  onUndoSkip: (row: number) => void;
  onReplace: () => void;
}

/** How many good rows to show before the ones that need a fix. */
const SAMPLE_OK_ROWS = 2;

/** The checked file: a few good rows, then every row that needs a fix. */
export function ImportPreview({
  preview,
  skipRows,
  onSkipRow,
  onUndoSkip,
  onReplace,
}: ImportPreviewProps) {
  const shown = [
    ...preview.rows.filter((r) => !r.problem).slice(0, SAMPLE_OK_ROWS),
    ...preview.rows.filter((r) => r.problem),
  ].sort((a, b) => a.row - b.row);
  const toFix = needsFixCount(preview, skipRows);
  const skipped = skipRows.length;

  const renews = (row: ImportRow) =>
    row.renewsOn ? formatDate(row.renewsOn) : row.renewsText || '—';

  function check(row: ImportRow) {
    if (!row.problem) {
      return (
        <span className="inline-flex items-center gap-1.5 text-success">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          Looks good
        </span>
      );
    }
    if (skipRows.includes(row.row)) {
      return (
        <span className="text-muted-foreground">
          Skipped.{' '}
          <Button
            type="button"
            variant="link"
            size="link"
            className="text-sm"
            onClick={() => onUndoSkip(row.row)}
            aria-label={`Undo skip for row ${row.row}`}
          >
            Undo
          </Button>
        </span>
      );
    }
    return (
      <span className="inline-flex items-start gap-1.5 text-danger">
        <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {row.problem} Fix it and upload again, or{' '}
          <Button
            type="button"
            variant="link"
            size="link"
            className="text-sm text-danger hover:text-danger"
            onClick={() => onSkipRow(row.row)}
            aria-label={`Skip row ${row.row}`}
          >
            skip this row
          </Button>
          .
        </span>
      </span>
    );
  }

  const tint = (row: ImportRow) =>
    row.problem && !skipRows.includes(row.row) ? 'bg-danger-soft' : undefined;

  return (
    <section
      aria-labelledby="preview-heading"
      className="overflow-hidden rounded-card border border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3">
        <h2 id="preview-heading" className="min-w-0 truncate text-sm font-semibold">
          {preview.fileName} · {preview.rowCount} rows
        </h2>
        <p className="text-sm font-medium" aria-live="polite">
          <span className="text-success">{preview.readyCount} ready</span>
          {toFix > 0 && <span className="text-danger"> · {toFix} needs a fix</span>}
          {skipped > 0 && <span className="text-muted-foreground"> · {skipped} skipped</span>}
        </p>
      </div>

      {/* Table from 768px */}
      <table className="hidden w-full text-sm md:table">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 font-semibold">
              Row
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              App
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Seats
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Renews
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Check
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.row} className={cn('border-t border-border align-top', tint(row))}>
              <td className="px-4 py-2.5 tabular-nums">{row.row}</td>
              <td className="px-4 py-2.5 font-medium">{row.app || '—'}</td>
              <td className="px-4 py-2.5 tabular-nums">{row.seats ?? '—'}</td>
              <td className="whitespace-nowrap px-4 py-2.5">{renews(row)}</td>
              <td className="px-4 py-2.5">{check(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Cards on phones */}
      <ul className="divide-y divide-border md:hidden">
        {shown.map((row) => (
          <li key={row.row} className={cn('grid gap-1 px-4 py-3 text-sm', tint(row))}>
            <p className="font-medium">
              <span className="text-muted-foreground">Row {row.row} · </span>
              {row.app || '—'}
            </p>
            <p className="text-muted-foreground">
              {row.seats ?? '—'} seats · renews {renews(row)}
            </p>
            <div>{check(row)}</div>
          </li>
        ))}
      </ul>

      {preview.rowCount > shown.length && (
        <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          Showing {shown.length} of {preview.rowCount} rows. The rest look good.
        </p>
      )}
      <div className="border-t border-border px-4 py-2.5">
        <Button type="button" variant="link" size="link" className="text-sm" onClick={onReplace}>
          Replace file
        </Button>
      </div>
    </section>
  );
}
