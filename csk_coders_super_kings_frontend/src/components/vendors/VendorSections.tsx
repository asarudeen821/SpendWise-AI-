import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { VendorDetail } from '@/api/vendors';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';

const rowLink =
  'flex min-h-11 items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-0 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm';

/** Each app links to its subscription; each contract to Contracts. */
export function VendorAppsContracts({ vendor, slug }: { vendor: VendorDetail; slug: string }) {
  const apps = vendor.apps.filter((a) => a.status !== 'RETIRED');
  return (
    <section aria-labelledby="vendor-apps-title">
      <h3 id="vendor-apps-title" className="text-sm font-semibold">
        Apps and contracts
      </h3>
      {apps.length === 0 && vendor.contracts.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No apps or contracts with this vendor.</p>
      ) : (
        <ul className="mt-1">
          {apps.map((a) => (
            <li key={a.id}>
              <Link
                to={paths.companyPage(slug, `subscriptions/${encodeURIComponent(a.id)}`)}
                className={rowLink}
              >
                <span className="min-w-0 truncate">
                  {a.name} · {a.seatsPurchased.toLocaleString('en-IN')}{' '}
                  {a.seatsPurchased === 1 ? 'seat' : 'seats'}
                </span>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                  {a.renewalDate ? `Renews ${formatDate(a.renewalDate)}` : 'No renewal date'}
                </span>
              </Link>
            </li>
          ))}
          {vendor.contracts.map((c) => (
            <li key={c.id}>
              <Link
                to={paths.companyPage(slug, `contracts?contract=${encodeURIComponent(c.id)}`)}
                className={rowLink}
              >
                <span className="min-w-0 truncate">{c.reference}</span>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                  Ends {formatDate(c.endDate)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Open savings ideas for this vendor's apps; each opens Savings ideas. */
export function VendorSavings({ vendor, slug }: { vendor: VendorDetail; slug: string }) {
  const ideas = vendor.openRecommendations;
  return (
    <section aria-labelledby="vendor-savings-title">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="vendor-savings-title" className="text-sm font-semibold">
          Savings ideas
        </h3>
        {ideas.length > 0 && (
          <span className="text-xs font-semibold text-success">
            {vendor.openSavingsTotal.formatted} a year
          </span>
        )}
      </div>
      {ideas.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No open savings ideas for this vendor.</p>
      ) : (
        <ul className="mt-1">
          {ideas.map((r) => (
            <li key={r.id}>
              <Link
                to={paths.companyPage(slug, `savings-ideas?idea=${encodeURIComponent(r.id)}`)}
                className={rowLink}
              >
                <span className="min-w-0">{r.title}</span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-success">
                  {r.amount.formatted}
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
