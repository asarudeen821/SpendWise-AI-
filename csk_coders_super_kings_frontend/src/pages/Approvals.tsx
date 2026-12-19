import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { ApprovalDetailPane } from '@/components/approvals/ApprovalDetailPane';
import { ApprovalsList } from '@/components/approvals/ApprovalsList';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useApproval, useApprovalList } from '@/hooks/useApprovals';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { ROLE_LABEL } from '@/lib/roles';

/** "Kavya Lakshmi" → "Kavya L." */
const shortName = (full: string) => {
  const [first = '', ...rest] = full.trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last.charAt(0)}.` : first;
};

/** /m/:merchantSlug/approvals */
export default function Approvals() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`Approvals · ${company.name}`);
  const isDesktop = useIsDesktop();
  const [params, setParams] = useSearchParams();
  const list = useApprovalList();

  // On a wide screen the first approval is open; on a phone you pick one from the list
  const chosen = params.get('id');
  const first = list.data?.items[0]?.id ?? null;
  const selectedId =
    chosen && list.data?.items.some((i) => i.id === chosen) ? chosen : isDesktop ? first : null;
  const detail = useApproval(selectedId);
  const select = (id: string) => setParams({ id }, { replace: true });

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-heading text-[26px] font-semibold leading-tight">Approvals</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Signed in as {user ? shortName(user.name) : 'you'} ({ROLE_LABEL[company.role]}). Every
          change goes App owner → Finance → Procurement. Approved changes become tasks on the
          Execution page. You can approve, send back for changes, or reject.
        </p>
      </div>

      {list.isError ? (
        <InlineError
          message="We couldn't load your approvals."
          onRetry={() => void list.refetch()}
        />
      ) : !list.data ? (
        <div
          role="status"
          aria-label="Loading approvals"
          className="grid gap-4 md:grid-cols-[minmax(260px,32%)_1fr]"
        >
          <Skeleton className="h-80" />
          <Skeleton className="hidden h-96 md:block" />
        </div>
      ) : list.data.items.length === 0 ? (
        <Card className="grid justify-items-start gap-3 p-6">
          <p className="font-semibold">Nothing to approve yet</p>
          <p className="text-muted-foreground">
            When someone sends a savings idea for approval, it shows up here.
          </p>
          <Button asChild variant="outline">
            <Link to={paths.companyPage(company.slug, 'savings-ideas')}>See savings ideas</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(260px,32%)_1fr]">
          {(isDesktop || !selectedId) && (
            <ApprovalsList data={list.data} selectedId={selectedId} onSelect={select} />
          )}
          {selectedId &&
            (detail.isError ? (
              <InlineError
                message="We couldn't load this approval."
                onRetry={() => void detail.refetch()}
              />
            ) : !detail.data ? (
              <Skeleton className="h-96" />
            ) : (
              <ApprovalDetailPane
                approval={detail.data}
                slug={company.slug}
                onBack={isDesktop ? null : () => setParams({}, { replace: true })}
              />
            ))}
        </div>
      )}
    </div>
  );
}
