import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { Idea } from '@/api/recommendations';
import { InlineError } from '@/components/common/InlineError';
import { IdeaCard } from '@/components/savings/IdeaCard';
import { isIdeaType, TYPE_LABEL } from '@/components/savings/labels';
import { SummaryRow } from '@/components/savings/SummaryRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDismissIdea, useIdeas, useSendIdeas } from '@/hooks/useIdeas';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSession } from '@/hooks/useSession';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { canActOnIdea } from '@/lib/roles';
import { matchesWaste, readWaste, WASTE_LABEL } from '@/lib/wasteFilter';

const NONE: ReadonlySet<string> = new Set();

/** /m/:merchantSlug/recommendations */
export default function SavingsIdeas() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`Savings ideas · ${company.name}`);

  const [params, setParams] = useSearchParams();
  // ?waste= (from the Overview waste bars) narrows the list; an unknown key is ignored
  const waste = readWaste(params.get('waste'));
  const rawType = params.get('type');
  // One filter at a time: while ?waste is on, the tiles show everything and none is picked
  const type = !waste && isIdeaType(rawType) ? rawType : undefined;
  const setType = (next: typeof type) => setParams(next ? { type: next } : {}, { replace: true });
  const clearWaste = () => {
    const next = new URLSearchParams(params);
    next.delete('waste');
    setParams(next, { replace: true });
  };
  const wasteLabel = waste ? WASTE_LABEL[waste] : '';

  const ideas = useIdeas(type);
  // ?idea=<id> (from Usage analytics' "See idea"): that idea is highlighted and brought into view
  const focusId = params.get('idea');
  const focusRef = useRef<HTMLLIElement>(null);
  const focused = Boolean(focusId && ideas.data?.items.some((i) => i.id === focusId));
  useEffect(() => {
    if (!focused) return;
    focusRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    focusRef.current?.focus({ preventScroll: true });
  }, [focused]);
  const dismiss = useDismissIdea();
  const send = useSendIdeas(company.slug);

  // Ticks belong to the view you ticked them in
  const [ticks, setTicks] = useState<{ view: string; ids: ReadonlySet<string> }>({
    view: '',
    ids: NONE,
  });
  const view = waste ?? type ?? 'all';
  const selected = ticks.view === view ? ticks.ids : NONE;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setTicks({ view, ids: next });
  };
  const clear = () => setTicks({ view, ids: NONE });

  const all = ideas.data?.items ?? [];
  const items = waste ? all.filter((i) => matchesWaste(i, waste)) : all;
  const canAct = (i: Idea) => canActOnIdea(company.role, i.owner?.id ?? null, user?.id ?? null);
  const chosen = items.filter((i) => selected.has(i.id) && canAct(i));
  const chosenTotal = chosen.reduce((s, i) => s + i.saving, 0);

  const sendIdeas = (list: Idea[]) =>
    send.mutate(list, { onSuccess: () => setTicks({ view, ids: NONE }) });

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="font-heading text-[26px] font-semibold leading-tight">Savings ideas</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          We look at 90 days of usage, prices, procurement records and HR changes. We flag unused,
          rarely used, unassigned and duplicate seats, leavers, too many seats, renewals worth
          renegotiating, and plans that cost more than you need. Ideas are advice only: nothing
          changes until it is approved. Pick the ideas you agree with and send them for approval.
        </p>
      </div>

      {ideas.isError ? (
        <InlineError
          message="We couldn't load your savings ideas."
          onRetry={() => void ideas.refetch()}
        />
      ) : !ideas.data ? (
        <div role="status" aria-label="Loading savings ideas" className="grid gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-4 w-56" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        <>
          <SummaryRow summary={ideas.data.summary} active={type} onPick={setType} />

          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {waste && (
              <Button
                variant="outline"
                size="sm"
                className="text-foreground"
                aria-label={`Remove filter: ${wasteLabel}`}
                onClick={clearWaste}
              >
                Showing: {wasteLabel} <span aria-hidden="true">×</span>
              </Button>
            )}
            <p>
              {waste ? (
                <>
                  Showing{' '}
                  <strong className="text-foreground">
                    {items.length} {items.length === 1 ? 'idea' : 'ideas'}
                  </strong>{' '}
                  for {wasteLabel.toLowerCase()}, biggest saving first
                </>
              ) : type ? (
                <>
                  Showing{' '}
                  <strong className="text-foreground">
                    {items.length} {TYPE_LABEL[type]}
                  </strong>{' '}
                  {items.length === 1 ? 'idea' : 'ideas'}, biggest saving first
                </>
              ) : (
                <>
                  Showing <strong className="text-foreground">all {items.length} ideas</strong>,
                  biggest saving first
                </>
              )}
            </p>
            {type && (
              <Button variant="outline" size="sm" onClick={() => setType(undefined)}>
                Show all ideas
              </Button>
            )}
          </div>

          {items.length === 0 ? (
            <Card className="grid justify-items-start gap-3 p-6">
              <p className="font-semibold">
                {waste
                  ? `No ideas for ${wasteLabel.toLowerCase()} right now`
                  : type
                    ? `No ${TYPE_LABEL[type]} ideas right now`
                    : 'No savings ideas right now'}
              </p>
              <p className="text-muted-foreground">
                {waste || type
                  ? 'Try another kind, or look at all of them.'
                  : 'Every idea has been sent or set aside. New ones show up as we see more usage.'}
              </p>
              {waste ? (
                <Button variant="outline" onClick={clearWaste}>
                  Show all ideas
                </Button>
              ) : type ? (
                <Button variant="outline" onClick={() => setType(undefined)}>
                  Show all ideas
                </Button>
              ) : (
                <Button asChild variant="outline">
                  <Link to={paths.companyPage(company.slug, 'approvals')}>See approvals</Link>
                </Button>
              )}
            </Card>
          ) : (
            <ul className="grid gap-3" aria-busy={ideas.isFetching}>
              {items.map((idea) => (
                <li
                  key={idea.id}
                  ref={idea.id === focusId ? focusRef : undefined}
                  tabIndex={idea.id === focusId ? -1 : undefined}
                  aria-current={idea.id === focusId ? 'true' : undefined}
                  className={
                    idea.id === focusId
                      ? 'rounded-card ring-2 ring-primary ring-offset-2 focus:outline-none'
                      : undefined
                  }
                >
                  <IdeaCard
                    idea={idea}
                    canAct={canAct(idea)}
                    checked={selected.has(idea.id)}
                    busy={send.isPending || dismiss.isPending}
                    onToggle={() => toggle(idea.id)}
                    onNotNow={() => dismiss.mutate(idea)}
                    onSend={() => sendIdeas([idea])}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {chosen.length > 0 && (
        <div role="region" aria-label="Chosen ideas" className="sw-tray sw-fade justify-between">
          <p className="text-sm font-semibold">
            {chosen.length} chosen · {formatINR(chosenTotal)} a year
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="text-foreground"
              onClick={clear}
              disabled={send.isPending}
            >
              Clear
            </Button>
            <Button onClick={() => sendIdeas(chosen)} disabled={send.isPending}>
              {send.isPending ? 'Sending…' : `Send ${chosen.length} for approval`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
