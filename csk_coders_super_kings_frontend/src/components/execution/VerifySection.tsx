import { useRef, useState } from 'react';
import type { EvidenceKind, TaskDetail } from '@/api/execution';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useAttachEvidence, useVerifyTask } from '@/hooks/useExecution';
import { KIND_LABEL } from './labels';

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

/** Proof is a PDF, PNG or JPG up to 10 MB; the server checks it again. */
function checkFile(file: File): string | null {
  if (file.size > MAX_BYTES) return 'The proof must be 10 MB or smaller';
  return /\.(pdf|png|jpe?g)$/i.test(file.name) ? null : 'The proof must be a PDF, PNG or JPG';
}

interface VerifySectionProps {
  task: TaskDetail;
  canAttach: boolean;
  canVerify: boolean;
}

/** A task waiting to verify: two checks, proof, and "Mark as realised" once all three are done. */
export function VerifySection({ task, canAttach, canVerify }: VerifySectionProps) {
  const [vendorCount, setVendorCount] = useState(false);
  const [records, setRecords] = useState(false);
  const [kind, setKind] = useState<EvidenceKind>('CREDIT_NOTE');
  const [fileError, setFileError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const attach = useAttachEvidence();
  const verify = useVerifyTask();

  const hasProof = task.evidence.length > 0;
  const ready = vendorCount && records && hasProof;

  return (
    <section aria-labelledby="verify-title" className="mt-5 grid gap-3 border-t border-border pt-4">
      <h3 id="verify-title" className="text-sm font-semibold">
        Check before counting the saving
      </h3>

      <div className="flex items-start gap-2.5">
        <Checkbox
          id={`vendor-${task.id}`}
          checked={vendorCount}
          onCheckedChange={(v) => setVendorCount(v === true)}
          className="mt-0.5"
        />
        <Label htmlFor={`vendor-${task.id}`} className="cursor-pointer font-normal leading-snug">
          Vendor shows the new seat count
        </Label>
      </div>
      <div className="flex items-start gap-2.5">
        <Checkbox
          id={`records-${task.id}`}
          checked={records}
          onCheckedChange={(v) => setRecords(v === true)}
          className="mt-0.5"
        />
        <Label htmlFor={`records-${task.id}`} className="cursor-pointer font-normal leading-snug">
          Licence records in SpendWise match
        </Label>
      </div>

      {task.evidence.length > 0 ? (
        <ul aria-label="Proof attached" className="grid gap-1.5">
          {task.evidence.map((e) => (
            <li key={e.id} className="text-sm">
              <a
                href={e.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {e.fileName}
              </a>
              <span className="text-xs text-muted-foreground"> · {KIND_LABEL[e.kind]}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {canAttach ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label="Type of proof"
              value={kind}
              onChange={(e) => setKind(e.target.value as EvidenceKind)}
              className="h-10 w-44"
            >
              {(Object.keys(KIND_LABEL) as EvidenceKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </NativeSelect>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={attach.isPending}
              onClick={() => input.current?.click()}
            >
              {attach.isPending ? 'Attaching…' : hasProof ? 'Attach more proof' : 'Attach proof'}
            </Button>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose a proof file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ''; // the same file can be chosen again
                if (!file) return;
                const problem = checkFile(file);
                setFileError(problem);
                if (!problem) attach.mutate({ task, kind, file });
              }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Revised invoice, credit note or vendor screenshot
          </p>
          {fileError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {fileError}
            </p>
          ) : null}
        </div>
      ) : null}

      {canVerify ? (
        <div className="grid gap-1.5">
          <Button
            type="button"
            className="w-full"
            disabled={!ready || verify.isPending}
            aria-describedby="verify-hint"
            onClick={() => verify.mutate(task)}
          >
            {verify.isPending ? 'Marking…' : 'Mark as realised'}
          </Button>
          {!ready ? (
            <p id="verify-hint" className="text-xs text-muted-foreground">
              Tick both checks and attach proof to continue.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Finance, an owner or an admin marks it as realised once the checks are done and proof is
          attached.
        </p>
      )}
    </section>
  );
}
