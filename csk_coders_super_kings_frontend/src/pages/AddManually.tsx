import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Membership } from '@/api/auth';
import type { DuplicateChoice, ManualKind, ManualValues } from '@/api/manual';
import { EmptyState } from '@/components/common/EmptyState';
import { ChecksPanel } from '@/components/manual/ChecksPanel';
import { ManualForm, type SubmitArgs } from '@/components/manual/ManualForm';
import { MissingPricesPanel } from '@/components/manual/MissingPricesPanel';
import { buttonVariants } from '@/components/ui/button';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useManualCheck, useMissingPrices, useSaveManual } from '@/hooks/useManual';
import { useSubscriptionOptions } from '@/hooks/useSubscriptions';
import { errorMessage } from '@/lib/errorMessage';
import { kindDef, kindsFor, summaryFor } from '@/lib/manualKinds';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** /m/:merchantSlug/integrations/add */
export default function AddManually() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Add data manually · ${company.name}`);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const kinds = kindsFor(company.role);
  const back = paths.companyPage(company.slug, 'integrations');

  const asked = params.get('kind');
  const kind: ManualKind =
    kinds.find((k) => k.kind === asked)?.kind ?? kinds[0]?.kind ?? 'subscription';
  const def = kindDef(kind);

  const [values, setValues] = useState<ManualValues>(def.defaults);
  const [choice, setChoice] = useState<{ id: string; choice: DuplicateChoice } | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const options = useSubscriptionOptions();
  const prices = useMissingPrices();
  const save = useSaveManual();

  const touched = Object.entries(values).some(([k, v]) => v !== (def.defaults[k] ?? ''));
  const settled = useDebouncedValue(values, 400);
  const check = useManualCheck(kind, settled, touched);
  const result = check.data;
  const duplicate = result?.duplicate ?? null;
  const picked: DuplicateChoice | null =
    duplicate && choice?.id === duplicate.id ? choice.choice : null;

  const blockedReason = result?.checks.some((c) => c.state === 'error')
    ? 'Fix the checks marked × before saving.'
    : duplicate && !picked
      ? 'Say whether this is the same record or a separate one before saving.'
      : '';

  const onSubmit = ({ values: v, file, another }: SubmitArgs) => {
    setServerError(null);
    save.mutate(
      {
        kind,
        values: v,
        file,
        duplicate: duplicate && picked ? { id: duplicate.id, choice: picked } : undefined,
      },
      {
        onSuccess: (saved) => {
          toast.success(`${saved.name} saved. Savings will refresh in about a minute.`);
          if (another) {
            setChoice(null);
            setValues(def.defaults);
            setResetKey((n) => n + 1);
          } else navigate(back);
        },
        onError: (e) => setServerError(errorMessage(e, 'We could not save this. Try again.')),
      },
    );
  };

  if (kinds.length === 0) {
    return (
      <EmptyState
        title="You can’t add data by hand"
        body="Ask an admin to add this, or upload a file instead."
        action={
          <Link className={buttonVariants()} to={back}>
            Back to Integrations
          </Link>
        }
      />
    );
  }

  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex items-center gap-1 text-sm text-muted-foreground"
          >
            <Link
              to={back}
              className="rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Integrations
            </Link>
            <ChevronRight className="size-3.5" aria-hidden="true" />
            <span aria-current="page">Add manually</span>
          </nav>
          <h2 className="font-heading text-2xl font-bold">Add data manually</h2>
          <p className="mt-1 max-w-2xl text-muted-foreground">
            For a few records that aren’t in any connected system or spreadsheet. Every entry goes
            through the same data checks as an import before it is saved.
          </p>
        </div>
        <Link to={back} className={buttonVariants({ variant: 'outline' })}>
          Import a file instead
        </Link>
      </header>

      {prices.data &&
      prices.data.items.length > 0 &&
      kinds.some((k) => k.kind === 'subscription') ? (
        <MissingPricesPanel items={prices.data.items} />
      ) : null}

      <section aria-labelledby="kind-title">
        <h3 id="kind-title" className="mb-2 text-sm font-semibold">
          What are you adding?
        </h3>
        <div role="group" aria-labelledby="kind-title" className="flex flex-wrap gap-2">
          {kinds.map((k) => (
            <button
              key={k.kind}
              type="button"
              aria-pressed={k.kind === kind}
              onClick={() => {
                setParams(k.kind === kinds[0]?.kind ? {} : { kind: k.kind }, { replace: true });
                setValues(k.defaults);
                setChoice(null);
                setServerError(null);
              }}
              className={cn(
                'rounded-full border px-4 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                k.kind === kind
                  ? 'border-brand-navy bg-brand-navy text-primary-foreground'
                  : 'border-border bg-card hover:bg-slate-50',
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ManualForm
          key={kind}
          kind={kind}
          departments={options.data?.departments ?? []}
          blockedReason={blockedReason}
          saving={save.isPending}
          serverError={serverError}
          resetKey={resetKey}
          onValues={setValues}
          onSubmit={onSubmit}
          onCancel={() => navigate(back)}
        />
        <ChecksPanel
          result={result}
          loading={check.isPending && touched}
          fetching={check.isFetching}
          failed={check.isError && !result}
          idle={!touched}
          duplicate={duplicate}
          choice={picked}
          onChoose={(c) => duplicate && setChoice({ id: duplicate.id, choice: c })}
          summary={summaryFor(kind, values, result?.facts)}
        />
      </div>
    </div>
  );
}
