import { Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/** Backup codes, shown once: copy or download them before closing. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const text = `SpendWise backup codes\nEach code works once.\n\n${codes.join('\n')}\n`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast.success('Backup codes copied');
    } catch {
      toast.error("We couldn't copy the codes. Select them and copy by hand.");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'spendwise-backup-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid gap-4">
      <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning">
        Save these somewhere safe. Each code works once, and you won't see them again.
      </p>
      <ul
        aria-label="Backup codes"
        className="grid grid-cols-2 gap-2 rounded-control border border-border bg-background p-3 font-mono text-sm"
      >
        {codes.map((code) => (
          <li key={code} className="text-center tracking-wider text-foreground">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          <Copy aria-hidden="true" /> Copy codes
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <Download aria-hidden="true" /> Download
        </Button>
      </div>
    </div>
  );
}
