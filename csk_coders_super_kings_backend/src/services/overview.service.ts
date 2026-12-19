import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, Employee, Vendor } from '../models';
import { savingsSummary } from './savings.service';

/** The dashboard numbers for the current company. Retired apps no longer count toward spend or seats. */
export async function overview(db: TenantDb) {
  const [people, vendors, appAgg, savings] = await Promise.all([
    db.count(Employee, { status: 'ACTIVE' }), // leavers don't count
    db.count(Vendor, { mergedIntoId: null }),
    App.aggregate<{ apps: number; seats_purchased: number; seats_used: number; spend: number }>([
      { $match: { merchantId: db.merchantId, status: { $ne: 'RETIRED' } } },
      {
        $group: {
          _id: null,
          apps: { $sum: 1 },
          seats_purchased: { $sum: '$seatsPurchased' },
          seats_used: { $sum: '$seatsUsed' },
          spend: { $sum: '$annualCost' },
        },
      },
    ]),
    savingsSummary(db),
  ]);

  const t = appAgg[0] ?? { apps: 0, seats_purchased: 0, seats_used: 0, spend: 0 };
  return {
    people,
    apps: t.apps,
    vendors,
    seats: {
      purchased: t.seats_purchased,
      used: t.seats_used,
      unused: t.seats_purchased - t.seats_used,
      utilisationPct: t.seats_purchased > 0 ? Math.round((t.seats_used / t.seats_purchased) * 1000) / 10 : 0,
    },
    spend: t.spend,
    spendFormatted: formatInr(t.spend),
    savings: {
      found: savings.found,
      foundFormatted: savings.foundFormatted,
      open: savings.byStatus.OPEN.amount,
      approved: savings.byStatus.APPROVED.amount,
      implemented: savings.byStatus.IMPLEMENTED.amount,
    },
  };
}
