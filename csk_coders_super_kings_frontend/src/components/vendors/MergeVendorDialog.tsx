import { useState } from 'react';
import { toast } from 'sonner';
import type { VendorDetail, VendorListItem } from '@/api/vendors';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useMergeVendor } from '@/hooks/useVendors';
import { failureText } from './vendorFormat';

interface Props {
  vendor: VendorDetail;
  /** Every vendor of the company, to pick the one to keep. */
  vendors: VendorListItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMerged: (intoVendorId: string) => void;
}

/** Merge a duplicate (e.g. "Zoom" and "Zoom Video Inc") into the vendor to keep. Owners and admins only. */
export function MergeVendorDialog({ vendor, vendors, open, onOpenChange, onMerged }: Props) {
  const [intoId, setIntoId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const merge = useMergeVendor(vendor.id);
  const others = vendors
    .filter((v) => v.id !== vendor.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  const into = others.find((v) => v.id === intoId);
  const apps = vendor.apps.length;
  const contracts = vendor.contracts.length;

  const submit = async () => {
    if (!into) {
      setError('Choose the vendor to keep');
      return;
    }
    // mutateAsync, not mutate(cb): this dialog unmounts with the merged vendor's panel,
    // and the page must still move on to the vendor that was kept.
    try {
      const r = await merge.mutateAsync(into.id);
      toast.success(`Merged ${vendor.name} into ${into.name}`, {
        description: `${r.moved.apps} ${r.moved.apps === 1 ? 'app' : 'apps'} and ${r.moved.contracts} ${r.moved.contracts === 1 ? 'contract' : 'contracts'} moved.`,
      });
      onOpenChange(false);
      onMerged(into.id);
    } catch (e) {
      setError(failureText(e, "We couldn't merge these vendors. Try again."));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setError(null);
      }}
    >
      <DialogContent>
        <DialogTitle className="font-heading text-lg font-semibold">
          Merge {vendor.name} into another vendor
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          Use this when the same vendor appears twice. Its {apps} {apps === 1 ? 'app' : 'apps'},{' '}
          {contracts} {contracts === 1 ? 'contract' : 'contracts'} and all invoices move to the
          vendor you keep. This can't be undone.
        </DialogDescription>
        <div className="mt-4 grid gap-1.5">
          <Label htmlFor="merge-into">Vendor to keep</Label>
          <NativeSelect
            id="merge-into"
            value={intoId}
            onChange={(e) => {
              setIntoId(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'merge-error' : undefined}
          >
            <option value="">Choose a vendor</option>
            {others.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </NativeSelect>
          {error && (
            <p id="merge-error" role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button type="button" onClick={() => void submit()} disabled={merge.isPending}>
            {merge.isPending ? 'Merging…' : into ? `Merge into ${into.name}` : 'Merge'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
