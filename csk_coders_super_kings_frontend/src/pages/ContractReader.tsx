import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import type { Membership } from '@/api/auth';
import type { ExtractJob, FoundFields as Found, SaveFromJob } from '@/api/contractReader';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { DocumentPreview } from '@/components/contractReader/DocumentPreview';
import { FoundFields } from '@/components/contractReader/FoundFields';
import { ReadFailed } from '@/components/contractReader/ReadFailed';
import { ReaderDropZone } from '@/components/contractReader/ReaderDropZone';
import { ReadingProgress } from '@/components/contractReader/ReadingProgress';
import { RecentReads } from '@/components/contractReader/RecentReads';
import { SavedStep, type SavedContract } from '@/components/contractReader/SavedStep';
import { AddContractDialog } from '@/components/contracts/ContractDialogs';
import { failureText } from '@/components/contracts/contractFormat';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useExtractJob,
  useReaderSubscriptions,
  useRecentReads,
  useSaveFromJob,
  useStartExtract,
  useStartSample,
} from '@/hooks/useContractReader';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { canManageContracts, canReadContracts } from '@/lib/roles';

const INTRO =
  'Upload a contract or order form. SpendWise finds the renewal date, notice period, price and seats, so you only check them.';

const isDone = (job: ExtractJob | undefined): job is ExtractJob & { fields: Found } =>
  job?.status === 'DONE' && job.fields !== null;

/** What the server said about an upload, for under the drop zone. */
const uploadProblem = (e: unknown): string | null => {
  if (!e) return null;
  if (e instanceof ApiError && e.fields?.file) return e.fields.file;
  return failureText(e, "We couldn't upload the file. Try again.");
};

/**
 * /m/:merchantSlug/contracts/read: read a contract with AI in four steps. Upload (or the sample), reading,
 * "What we found" (check and save), saved. The reading is in the URL (?job=<id>), so a refresh picks it up.
 */
export default function ContractReader() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Read a contract with AI · ${company.name}`);
  const { user } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const jobId = params.get('job');

  const allowed = canReadContracts(company.role);
  const canEnterByHand = canManageContracts(company.role);

  const recent = useRecentReads();
  const job = useExtractJob(allowed ? jobId : null);
  const start = useStartExtract();
  const sample = useStartSample();
  const save = useSaveFromJob();
  const subscriptions = useReaderSubscriptions();

  const [saved, setSaved] = useState<SavedContract | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [byHand, setByHand] = useState(false);

  // An app owner may save only to the apps they own.
  const pickable = useMemo(() => {
    const all = subscriptions.data;
    if (!all || company.role !== 'APP_OWNER') return all;
    return all.filter((s) => s.owner?.id === user?.id);
  }, [subscriptions.data, company.role, user?.id]);

  const openJob = (id: string | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set('job', id);
    else p.delete('job');
    setParams(p, { replace: false });
    setSaved(null);
    setPreviewPage(1);
    save.reset();
  };

  const startOver = () => {
    start.reset();
    sample.reset();
    openJob(null);
  };

  const onFile = (file: File) => {
    sample.reset();
    start.mutate(file, { onSuccess: ({ jobId: id }) => openJob(id) });
  };
  const onSample = () => {
    start.reset();
    sample.mutate(undefined, { onSuccess: ({ jobId: id }) => openJob(id) });
  };

  const onSave = (body: SaveFromJob) => {
    save.mutate(body, {
      onSuccess: (contract) => {
        const appName = contract.appName ?? contract.app?.name ?? contract.vendorName;
        setSaved({
          contractId: contract.id,
          appName,
          appId: contract.app?.id ?? null,
          endDate: contract.endDate,
          noticeDate: contract.noticeDate,
          valuePerYear: contract.valuePerYear.value,
        });
        toast.success(`Contract saved to ${appName}`);
      },
    });
  };

  const header = (
    <header className="grid gap-2">
      <Link
        to={paths.companyPage(company.slug, 'contracts')}
        className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Contracts
      </Link>
      <h1 className="font-heading text-[26px] font-semibold leading-tight">
        Read a contract with AI
      </h1>
      <p className="max-w-2xl text-muted-foreground">{INTRO}</p>
    </header>
  );

  if (!allowed) {
    return (
      <div className="grid gap-4">
        {header}
        <Card>
          <EmptyState
            title="You can't read contracts with AI"
            body="Ask an owner, admin, finance or procurement person in your company to add the contract."
            action={
              <Button asChild variant="outline" className="h-11">
                <Link to={paths.companyPage(company.slug, 'contracts')}>Back to Contracts</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const handDialog = byHand && (
    <AddContractDialog
      open
      withDocument={false}
      onOpenChange={(o) => !o && setByHand(false)}
      onAdded={(c) =>
        navigate(paths.companyPage(company.slug, `contracts?contract=${encodeURIComponent(c.id)}`))
      }
    />
  );

  const recentCard = (
    <RecentReads
      slug={company.slug}
      items={recent.data?.items}
      loading={recent.isPending}
      error={recent.isError}
      onRetry={() => void recent.refetch()}
    />
  );

  // Step 1: no reading open.
  if (!jobId) {
    return (
      <div className="grid gap-4">
        {header}
        <ReaderDropZone
          onFile={onFile}
          onSample={onSample}
          busy={start.isPending || sample.isPending}
          serverError={uploadProblem(start.error ?? sample.error)}
        />
        {recentCard}
        {handDialog}
      </div>
    );
  }

  let body;
  const data = job.data;
  if (saved) {
    body = <SavedStep slug={company.slug} saved={saved} onAnother={startOver} />;
  } else if (job.isError) {
    const missing = job.error instanceof ApiError && job.error.status === 404;
    body = missing ? (
      <Card>
        <EmptyState
          title="We couldn't find that reading"
          body="It may have been removed, or it belongs to another company."
          action={
            <Button type="button" className="h-11" onClick={startOver}>
              Read a contract
            </Button>
          }
        />
      </Card>
    ) : (
      <InlineError message="We couldn't check on the reading." onRetry={() => void job.refetch()} />
    );
  } else if (!data) {
    body = (
      <Card className="grid gap-3 p-6" aria-hidden="true">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-2 w-full" />
        <span className="sr-only" role="status">
          Loading the reading
        </span>
      </Card>
    );
  } else if (data.contractId) {
    body = (
      <SavedStep
        slug={company.slug}
        saved={{
          contractId: data.contractId,
          appName: data.match.subscription?.name ?? data.fields?.app.value ?? data.fileName,
          appId: data.match.subscription?.appId ?? null,
        }}
        onAnother={startOver}
      />
    );
  } else if (data.status === 'FAILED') {
    body = (
      <ReadFailed
        fileName={data.fileName}
        reason={data.error}
        onEnterByHand={canEnterByHand ? () => setByHand(true) : null}
        onTryAnother={startOver}
      />
    );
  } else if (isDone(data)) {
    body = (
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DocumentPreview job={data} page={previewPage} onPage={setPreviewPage} />
        <FoundFields
          key={data.id}
          job={data}
          subscriptions={pickable}
          subscriptionsLoading={subscriptions.isPending}
          saving={save.isPending}
          saveError={save.error}
          onSave={onSave}
          onAnotherFile={startOver}
          onShowPage={setPreviewPage}
        />
      </div>
    );
  } else {
    body = <ReadingProgress fileName={data.fileName} job={data} onCancel={startOver} />;
  }

  return (
    <div className="grid gap-4">
      {header}
      {body}
      {handDialog}
    </div>
  );
}
