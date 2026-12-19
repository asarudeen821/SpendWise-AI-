import { ArrowLeft, GitMerge, Pencil } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/api/api';
import type { Role } from '@/api/auth';
import type { VendorDetail, VendorListItem } from '@/api/vendors';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useVendorDetail } from '@/hooks/useVendors';
import { canEditVendor, canMergeVendors, canRefreshBrief } from '@/lib/roles';
import { EditContactDialog } from './EditContactDialog';
import { MergeVendorDialog } from './MergeVendorDialog';
import { VendorBrief } from './VendorBrief';
import { VendorAppsContracts, VendorSavings } from './VendorSections';
import { VendorSpendChart } from './VendorSpendChart';
import { VendorLogo } from './VendorBits';
import { pct } from './vendorFormat';

interface Props {
  vendorId: string;
  slug: string;
  role: Role;
  vendors: VendorListItem[];
  onMerged: (intoVendorId: string) => void;
  /** Shown on phones, where the detail covers the list. */
  onBack?: () => void;
}

/** Right side of the Vendors page: one vendor's spend, tip, apps, contracts, contact and savings. */
export function VendorDetailPanel({ vendorId, slug, role, vendors, onMerged, onBack }: Props) {
  const detail = useVendorDetail(vendorId);

  return (
    <div className="grid content-start gap-5 p-5" aria-busy={detail.isPending}>
      {onBack && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 justify-self-start"
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
          All vendors
        </Button>
      )}
      {detail.isPending ? (
        <DetailSkeleton />
      ) : detail.isError ? (
        <InlineError
          message={
            detail.error instanceof ApiError && detail.error.status === 404
              ? 'This vendor no longer exists. It may have been merged into another one.'
              : "We couldn't load this vendor."
          }
          onRetry={() => void detail.refetch()}
        />
      ) : (
        <Loaded
          vendor={detail.data}
          slug={slug}
          role={role}
          vendors={vendors}
          onMerged={onMerged}
        />
      )}
    </div>
  );
}

function Loaded({
  vendor,
  slug,
  role,
  vendors,
  onMerged,
}: {
  vendor: VendorDetail;
  slug: string;
  role: Role;
  vendors: VendorListItem[];
  onMerged: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const { kpis } = vendor;
  const contact = vendor.accountManager;

  return (
    <>
      <header className="flex items-start gap-3">
        <VendorLogo name={vendor.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-xl font-semibold leading-tight">{vendor.name}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {kpis.yearlySpend.formatted} a year · {pct(kpis.shareOfSpend)} of all software spend
          </p>
        </div>
        {canMergeVendors(role) && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setMerging(true)}>
            <GitMerge aria-hidden="true" />
            Merge
          </Button>
        )}
      </header>

      <VendorBrief vendorId={vendor.id} canRefresh={canRefreshBrief(role)} />
      <VendorSpendChart points={vendor.spendByYear} />
      <VendorAppsContracts vendor={vendor} slug={slug} />

      <section aria-labelledby="vendor-contact-title">
        <div className="flex items-center justify-between gap-2">
          <h3 id="vendor-contact-title" className="text-sm font-semibold">
            Contact
          </h3>
          {canEditVendor(role) && contact && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={`Edit contact at ${vendor.name}`}
              className="grid size-10 place-items-center rounded-control text-muted-foreground hover:bg-background hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {contact ? (
          <p className="mt-1 text-sm">
            {contact.name}, account manager
            {contact.email && (
              <>
                {' · '}
                <a
                  href={`mailto:${contact.email}`}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  {contact.email}
                </a>
              </>
            )}
            {contact.phone && <> · {contact.phone}</>}
          </p>
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <p>No account manager saved yet.</p>
            {canEditVendor(role) && (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                Add contact
              </Button>
            )}
          </div>
        )}
        {vendor.notes && (
          <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{vendor.notes}</p>
        )}
      </section>

      <VendorSavings vendor={vendor} slug={slug} />

      {canEditVendor(role) && (
        <EditContactDialog vendor={vendor} open={editing} onOpenChange={setEditing} />
      )}
      {canMergeVendors(role) && (
        <MergeVendorDialog
          vendor={vendor}
          vendors={vendors}
          open={merging}
          onOpenChange={setMerging}
          onMerged={onMerged}
        />
      )}
    </>
  );
}

function DetailSkeleton() {
  return (
    <div className="grid gap-5" aria-hidden="true">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-3.5 w-56" />
        </div>
      </div>
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-[150px] w-full" />
      <div className="grid gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  );
}
