import type { TemplateKind } from '@/lib/onboardingOptions';
import { api, apiText } from './api';

/** One row of an uploaded file, after the server's checks. */
export interface ImportRow {
  row: number;
  app: string;
  seats: number | null;
  /** ISO date when it could be read. */
  renewsOn: string | null;
  /** Exactly what the file said, shown when the date couldn't be read. */
  renewsText: string;
  /** null = looks good. */
  problem: string | null;
}

export interface ImportPreview {
  importId: string;
  fileName: string;
  rowCount: number;
  readyCount: number;
  rows: ImportRow[];
}

/** Checks the file; nothing is saved until commitImport. */
export function previewSubscriptions(file: File) {
  const body = new FormData();
  body.append('file', file);
  return api<ImportPreview>('/imports/subscriptions', { method: 'POST', body });
}

export const commitImport = (importId: string, skipRows: number[]) =>
  api<{ added: number }>(`/imports/${encodeURIComponent(importId)}/commit`, {
    method: 'POST',
    body: { skipRows },
  });

/** Fills the company with a realistic sample so people can explore without a file. */
export const seedSampleData = () => api<{ added: number }>('/seed/sample', { method: 'POST' });

/** Downloads a CSV template through the API (it needs the auth and company headers). */
export async function downloadTemplate(kind: TemplateKind): Promise<void> {
  const csv = await apiText(`/imports/templates/${kind}`);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `spendwise-${kind}-template.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
