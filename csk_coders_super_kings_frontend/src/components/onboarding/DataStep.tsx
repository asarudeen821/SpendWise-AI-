import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { dashboardKeys } from '@/hooks/useDashboard';
import {
  commitImport,
  previewSubscriptions,
  seedSampleData,
  type ImportPreview as Preview,
} from '@/api/imports';
import { onboardingKeys, type OnboardingDataSource } from '@/api/onboarding';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { validateDataFile } from '@/lib/validation/onboarding';
import { FileDropZone } from './FileDropZone';
import { ConnectSystemsCard } from './ConnectSystemsCard';
import { errorText, needsFixCount } from './helpers';
import { ImportPreview } from './ImportPreview';
import { SampleDataBanner } from './SampleDataBanner';
import { FieldError } from './shared';
import { StepFooter } from './StepFooter';
import { StepHeader } from './StepHeader';
import { TemplateCards } from './TemplateCards';

/** A checked file waiting for Continue. Kept by the wizard so Back doesn't lose it. */
export interface ImportDraft {
  preview: Preview;
  skipRows: number[];
}

interface DataStepProps {
  companyId: string;
  /** What the server already counts as the company's data. */
  dataSource: OnboardingDataSource | null;
  draft: ImportDraft | null;
  onDraftChange: (draft: ImportDraft | null) => void;
  onBack: () => void;
  onSkip: () => void;
  onDone: () => void;
}

const NOTHING_YET =
  'Upload your subscriptions file, connect a system or use sample data. You can also skip for now.';
const ROWS_TO_FIX = 'Fix or skip the rows that need it, then continue.';

/** Step 2 · "Bring in your software data". */
export function DataStep({
  companyId,
  dataSource,
  draft,
  onDraftChange,
  onBack,
  onSkip,
  onDone,
}: DataStepProps) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const refreshSummary = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: dashboardKeys.summary(companyId) }),
      queryClient.invalidateQueries({ queryKey: onboardingKeys.results(companyId) }),
    ]);

  const check = useMutation({
    mutationFn: previewSubscriptions,
    onSuccess: (preview) => {
      onDraftChange({ preview, skipRows: [] });
      setFormError(null);
    },
    onError: (err) => setFileError(errorText(err, "We couldn't check this file. Try again.")),
  });

  const commit = useMutation({
    mutationFn: ({ importId, skipRows }: { importId: string; skipRows: number[] }) =>
      commitImport(importId, skipRows),
    onSuccess: ({ added }) => {
      toast.success(`${added} ${added === 1 ? 'subscription' : 'subscriptions'} added`);
      onDraftChange(null);
      void refreshSummary();
      onDone();
    },
    onError: (err) =>
      setFormError(errorText(err, "We couldn't save your subscriptions. Try again.")),
  });

  const sample = useMutation({
    mutationFn: seedSampleData,
    onSuccess: () => {
      toast.success('Sample company loaded');
      onDraftChange(null);
      void refreshSummary();
      onDone();
    },
    onError: () => setFormError("We couldn't load the sample company. Try again."),
  });

  function onFile(file: File) {
    const problem = validateDataFile(file);
    setFileError(problem);
    setFormError(null);
    if (!problem) check.mutate(file);
  }

  function setSkips(skipRows: number[]) {
    if (!draft) return;
    onDraftChange({ ...draft, skipRows });
    setFormError(null);
  }

  function onContinue() {
    // A connected system is enough to go on with
    if (!draft && dataSource === 'INTEGRATION') return onDone();
    if (!draft) return setFormError(NOTHING_YET);
    if (needsFixCount(draft.preview, draft.skipRows) > 0) return setFormError(ROWS_TO_FIX);
    setFormError(null);
    commit.mutate({ importId: draft.preview.importId, skipRows: draft.skipRows });
  }

  const busy = check.isPending || commit.isPending || sample.isPending;
  const chooseFile = () => fileInput.current?.click();

  return (
    <div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <StepHeader
          step={2}
          title="Bring in your software data"
          subtitle="Start with the list of apps you pay for. You can add usage and HR data later — each one sharpens your savings report."
          documentTitle="Bring in your data"
        />
        <p className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm text-muted-foreground">
          <ShieldCheck className="size-4 text-success" aria-hidden="true" />
          Encrypted in transit and at rest
        </p>
      </div>

      <div className="mt-8 grid gap-8">
        <TemplateCards />

        <div className="grid gap-2">
          {draft && !check.isPending ? (
            <ImportPreview
              preview={draft.preview}
              skipRows={draft.skipRows}
              onSkipRow={(row) => setSkips([...draft.skipRows, row])}
              onUndoSkip={(row) => setSkips(draft.skipRows.filter((r) => r !== row))}
              onReplace={chooseFile}
            />
          ) : (
            <FileDropZone
              onFile={onFile}
              onChoose={chooseFile}
              checking={check.isPending ? (check.variables?.name ?? 'your file') : null}
              describedBy={fileError ? 'data-file-error' : undefined}
            />
          )}
          <FieldError id="data-file-error">{fileError}</FieldError>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="data-file-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onFile(file);
              event.target.value = '';
            }}
          />
        </div>

        <ConnectSystemsCard
          companyId={companyId}
          connectedSource={dataSource === 'INTEGRATION'}
          disabled={busy}
          onConnected={() => setFormError(null)}
        />

        <SampleDataBanner
          onUse={() => {
            setFormError(null);
            sample.mutate();
          }}
          loading={sample.isPending}
          disabled={busy}
        />
      </div>

      <FormError className="mt-6">{formError}</FormError>

      <StepFooter onBack={onBack} onSkip={onSkip} disabled={busy}>
        <Button type="button" onClick={onContinue} disabled={busy} className="w-full sm:w-auto">
          {commit.isPending ? 'Saving…' : 'Continue'}
        </Button>
      </StepFooter>
    </div>
  );
}
