import { ApiError } from '@/api/api';
import type { ImportPreview } from '@/api/imports';

/** The server's own words for a 4xx; a friendly fallback for anything else. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.status < 500 && error.message
    ? error.message
    : fallback;
}

/** Rows that still need a fix: they have a problem and haven't been skipped. */
export function needsFixCount(preview: ImportPreview, skipRows: number[]): number {
  return preview.rows.filter((r) => r.problem && !skipRows.includes(r.row)).length;
}
