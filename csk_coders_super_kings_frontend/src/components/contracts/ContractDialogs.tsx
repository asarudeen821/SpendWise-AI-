import { zodResolver } from '@hookform/resolvers/zod';
import { FileUp, X } from 'lucide-react';
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import type { ContractListItem } from '@/api/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useCreateContract, useUploadContractFile } from '@/hooks/useContracts';
import { useVendorDetail, useVendorList } from '@/hooks/useVendors';
import { cn } from '@/lib/utils';
import { checkPdf, failureText } from './contractFormat';

// Both dialogs are mounted only while open (see Contracts.tsx), so each opening starts empty.

/* ---------- file picker ---------- */

interface FilePickerProps {
  file: File | null;
  onChange: (file: File | null) => void;
  error: string | null;
  required: boolean;
}

/** Drop a PDF here or choose one. Keyboard: the button opens the file chooser. */
function PdfPicker({ file, onChange, error, required }: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const errorId = useId();

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) onChange(dropped);
  };

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`${errorId}-input`}>Contract PDF{required ? '' : ' (optional)'}</Label>
      {file ? (
        <div className="flex items-center gap-2 rounded-control border border-border bg-background/60 px-3 py-2 text-sm">
          <FileUp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`Remove ${file.name}`}
            className="grid size-8 place-items-center rounded-control text-muted-foreground hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'grid justify-items-center gap-2 rounded-control border border-dashed border-input px-4 py-5 text-center text-sm',
            over && 'border-primary bg-primary/[0.04]',
            error && 'border-danger',
          )}
        >
          <FileUp className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-muted-foreground">Drop the signed PDF here, up to 20 MB</p>
          <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
            Choose a PDF
          </Button>
        </div>
      )}
      <input
        ref={input}
        id={`${errorId}-input`}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          onChange(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      {error && (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/* ---------- add a contract ---------- */

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const schema = z
  .object({
    vendorId: z.string().min(1, 'Choose the vendor'),
    appId: z.string(),
    reference: z.string().trim().max(200, 'Keep the name under 200 characters'),
    startDate: z.string().regex(isoDate, 'Enter the start date'),
    endDate: z.string().regex(isoDate, 'Enter the end date'),
    noticeDays: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/, 'Enter the notice period in days')
      .refine((v) => Number(v) <= 365, 'Notice period is at most 365 days'),
    value: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Enter the value in rupees, like 270000'),
    autoRenew: z.boolean(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate > v.startDate, {
    path: ['endDate'],
    message: 'End date must be after the start date',
  });
type Values = z.infer<typeof schema>;

const EMPTY: Values = {
  vendorId: '',
  appId: '',
  reference: '',
  startDate: '',
  endDate: '',
  noticeDays: '30',
  value: '',
  autoRenew: true,
};

interface AddProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Start from the document ("Upload a contract"): the PDF is required. */
  withDocument: boolean;
  onAdded?: (contract: ContractListItem) => void;
}

/** Add a contract by hand, optionally with its signed PDF. */
export function AddContractDialog({ open, onOpenChange, withDocument, onAdded }: AddProps) {
  const create = useCreateContract();
  const upload = useUploadContractFile();
  const vendors = useVendorList('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const vendorId = useWatch({ control, name: 'vendorId' });
  const vendor = useVendorDetail(vendorId || null);
  const apps = vendor.data?.apps.filter((a) => a.status !== 'RETIRED') ?? [];
  // A different vendor has different subscriptions, so that choice starts again.
  const vendorField = register('vendorId', { onChange: () => setValue('appId', '') });

  const pick = (f: File | null) => {
    setFile(f);
    setFileError(f ? checkPdf(f) : null);
  };

  const busy = create.isPending || upload.isPending;

  const onSubmit = handleSubmit(async (v) => {
    if (withDocument && !file) return setFileError('Attach the signed PDF');
    if (file && checkPdf(file)) return setFileError(checkPdf(file));
    let added: ContractListItem;
    try {
      added = await create.mutateAsync({
        vendorId: v.vendorId,
        appId: v.appId || null,
        reference: v.reference || null,
        startDate: v.startDate,
        endDate: v.endDate,
        noticeDays: Number(v.noticeDays),
        value: Number(v.value),
        autoRenew: v.autoRenew,
      });
    } catch (e) {
      toast.error(failureText(e, "We couldn't add the contract. Try again."));
      return;
    }
    const name = added.appName ?? added.reference ?? added.vendorName;
    if (file) {
      try {
        await upload.mutateAsync({ id: added.id, file });
      } catch (e) {
        onOpenChange(false);
        onAdded?.(added);
        toast.error(
          `${name} was added, but the document didn't upload: ${failureText(e, 'try again')}. Use "Missing · upload" to try again.`,
        );
        return;
      }
    }
    onOpenChange(false);
    onAdded?.(added);
    toast.success(file ? `Contract added with ${file.name}` : `Contract added: ${name}`);
  });

  const field = (id: keyof Values, label: string, input: ReactNode, hint?: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`contract-${id}`}>{label}</Label>
      {input}
      {hint && !errors[id] && <p className="text-xs text-muted-foreground">{hint}</p>}
      {errors[id] && (
        <p id={`contract-${id}-error`} className="text-xs text-danger">
          {errors[id]?.message}
        </p>
      )}
    </div>
  );
  const aria = (id: keyof Values) => ({
    id: `contract-${id}`,
    'aria-invalid': errors[id] ? true : undefined,
    'aria-describedby': errors[id] ? `contract-${id}-error` : undefined,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle className="font-heading text-lg font-semibold">
          {withDocument ? 'Upload a contract' : 'Add a contract'}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {withDocument
            ? 'Attach the signed PDF and check the key dates. We work out the last day to change it from the notice period.'
            : 'The key dates and value. You can attach the signed PDF now or later.'}
        </DialogDescription>
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 grid gap-4" noValidate>
          {withDocument && <PdfPicker file={file} onChange={pick} error={fileError} required />}
          {field(
            'vendorId',
            'Vendor',
            <NativeSelect {...aria('vendorId')} {...vendorField} disabled={vendors.isPending}>
              <option value="">{vendors.isPending ? 'Loading vendors…' : 'Choose a vendor'}</option>
              {(vendors.data?.items ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </NativeSelect>,
          )}
          {field(
            'appId',
            'Subscription (optional)',
            <NativeSelect
              {...aria('appId')}
              {...register('appId')}
              disabled={!vendorId || vendor.isPending}
            >
              <option value="">
                {vendorId ? 'Whole vendor agreement' : 'Choose a vendor first'}
              </option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>,
          )}
          {field(
            'reference',
            'Contract name or PO number (optional)',
            <Input
              {...aria('reference')}
              autoComplete="off"
              placeholder="PO-2025-0611"
              {...register('reference')}
            />,
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              'startDate',
              'Start date',
              <Input {...aria('startDate')} type="date" {...register('startDate')} />,
            )}
            {field(
              'endDate',
              'End date',
              <Input {...aria('endDate')} type="date" {...register('endDate')} />,
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              'noticeDays',
              'Notice period (days)',
              <Input {...aria('noticeDays')} inputMode="numeric" {...register('noticeDays')} />,
              'Days before the end date you must tell the vendor.',
            )}
            {field(
              'value',
              'Contract value (₹)',
              <Input
                {...aria('value')}
                inputMode="decimal"
                placeholder="270000"
                {...register('value')}
              />,
              'For the whole term, in rupees.',
            )}
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 rounded border-muted-foreground/60 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              {...register('autoRenew')}
            />
            Renews on its own unless we act
          </label>
          {!withDocument && (
            <PdfPicker file={file} onChange={pick} error={fileError} required={false} />
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {create.isPending ? 'Adding…' : upload.isPending ? 'Uploading…' : 'Add contract'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- upload a missing document ---------- */

interface UploadProps {
  /** The contract to attach the document to; null = closed. */
  contract: ContractListItem | null;
  onClose: () => void;
}

/** "Missing · upload": attach the signed PDF to one contract. */
export function UploadDocumentDialog({ contract, onClose }: UploadProps) {
  const upload = useUploadContractFile();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = contract ? (contract.appName ?? contract.reference ?? contract.vendorName) : '';

  const pick = (f: File | null) => {
    setFile(f);
    setError(f ? checkPdf(f) : null);
  };

  const submit = () => {
    if (!contract) return;
    if (!file) return setError('Choose the signed PDF');
    const problem = checkPdf(file);
    if (problem) return setError(problem);
    upload.mutate(
      { id: contract.id, file },
      {
        onSuccess: () => {
          onClose();
          toast.success(`Document uploaded for ${name}`);
        },
        onError: (e) => setError(failureText(e, "We couldn't upload the document. Try again.")),
      },
    );
  };

  return (
    <Dialog open={contract !== null} onOpenChange={(o) => !o && !upload.isPending && onClose()}>
      <DialogContent>
        <DialogTitle className="font-heading text-lg font-semibold">
          Upload the document
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          The signed contract for {name}
          {contract ? ` (${contract.vendorName})` : ''}.
        </DialogDescription>
        <form
          className="mt-4 grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <PdfPicker file={file} onChange={pick} error={error} required />
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={upload.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={upload.isPending}>
              {upload.isPending ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
