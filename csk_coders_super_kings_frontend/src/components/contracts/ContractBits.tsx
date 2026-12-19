import { Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { getContractFileLink, type ContractListItem, type ContractStatus } from '@/api/contracts';
import { cn } from '@/lib/utils';
import { STATUS_LABEL, STATUS_TONE, failureText, noticeText } from './contractFormat';

/** "Decide now", "Change in approval", "Document missing", "Active". */
export function StatusPill({ status }: { status: ContractStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-semibold',
        STATUS_TONE[status],
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** The last day to change, with a countdown once it is close. */
export function NoticeCell({
  noticeDate,
  daysToNotice,
}: {
  noticeDate: string;
  daysToNotice: number;
}) {
  const n = noticeText(noticeDate, daysToNotice);
  return (
    <span
      className={cn('whitespace-nowrap', n.tone === 'danger' && 'font-semibold text-danger')}
      title={n.label}
    >
      {n.text}
    </span>
  );
}

/**
 * Opens a fresh 10-minute link to the document. The tab is opened straight away (so pop-up
 * blockers allow it) and pointed at the link once the server has made it.
 */
async function openDocument(contract: ContractListItem, download: boolean) {
  const tab = download ? null : window.open('', '_blank');
  try {
    const link = await getContractFileLink(contract.id);
    const url = `${link.url}${download ? '?download=1' : ''}`;
    if (download) {
      const a = document.createElement('a');
      a.href = url;
      a.download = link.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
  } catch (err) {
    tab?.close();
    toast.error(failureText(err, "We couldn't open the document. Try again."));
  }
}

interface DocumentCellProps {
  contract: ContractListItem;
  /** Shown only to roles that can upload; others see "Missing" as text. */
  onUpload?: (contract: ContractListItem) => void;
}

/** The file name (opens it) and a download button, or "Missing · upload". */
export function DocumentCell({ contract, onUpload }: DocumentCellProps) {
  const [busy, setBusy] = useState(false);
  const name = contract.appName ?? contract.reference ?? contract.vendorName;

  if (!contract.document) {
    return onUpload ? (
      <button
        type="button"
        onClick={() => onUpload(contract)}
        aria-label={`Upload the document for ${name}`}
        className="rounded-sm font-semibold text-warning underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Missing · upload
      </button>
    ) : (
      <span className="font-semibold text-warning">Missing</span>
    );
  }

  const run = (download: boolean) => {
    setBusy(true);
    void openDocument(contract, download).finally(() => setBusy(false));
  };

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={() => run(false)}
        disabled={busy}
        aria-label={`Open ${contract.document.fileName}`}
        className="truncate rounded-sm text-left text-primary underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
      >
        {contract.document.fileName}
      </button>
      <button
        type="button"
        onClick={() => run(true)}
        disabled={busy}
        aria-label={`Download ${contract.document.fileName}`}
        className="grid size-7 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <Download className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}
