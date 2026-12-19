import type { Subscription } from '@/api/subscriptions';
import { downloadFile, toCsv } from '@/lib/csv';

/** One CSV row per app, with plain numbers (not "₹4.2 L") so it sorts in a spreadsheet. */
export function exportSubscriptions(rows: Subscription[], fileName = 'subscriptions.csv') {
  downloadFile(
    fileName,
    toCsv([
      [
        'App',
        'Vendor',
        'Plan',
        'Department',
        'Owner',
        'Seats used',
        'Seats paid',
        'Yearly cost (INR)',
        'Renews on',
        'Status',
      ],
      ...rows.map((s) => [
        s.name,
        s.vendor,
        s.plan,
        s.department,
        s.owner?.name ?? '',
        s.seatsUsed,
        s.seatsPaid,
        s.yearlyCost,
        s.renewsOn ?? '',
        s.status,
      ]),
    ]),
  );
}
