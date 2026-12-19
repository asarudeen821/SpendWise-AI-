import { AlertTriangle, ExternalLink } from 'lucide-react';
import type { Contract } from '@/api/subscriptionDetail';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate, formatDayMonth } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-2.5 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

export function ContractCard({ contract, vendor }: { contract: Contract | null; vendor: string }) {
  const passed = contract !== null && contract.noticeDaysLeft < 0;
  return (
    <Card id="contract" className="scroll-mt-4 p-5">
      <h2 className="font-heading text-lg font-semibold">Contract</h2>
      {!contract ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No contract has been added for this app yet.
        </p>
      ) : (
        <>
          <dl className="mt-2">
            <Row label="Starts">{formatDate(contract.startDate)}</Row>
            <Row label="Ends">{formatDate(contract.endDate)}</Row>
            <Row label="Renews on its own">
              {contract.autoRenew ? `Yes, every ${contract.renewalTermMonths} months` : 'No'}
            </Row>
            <Row label="Last day to change it">
              <span className={cn(passed && 'text-danger')}>
                {formatDayMonth(contract.noticeDate)} ·{' '}
                {passed
                  ? 'already passed'
                  : `${contract.noticeDaysLeft} ${contract.noticeDaysLeft === 1 ? 'day' : 'days'} left`}
              </span>
            </Row>
            <Row label="Price per seat">{formatINR(contract.pricePerSeat)} a year</Row>
            {contract.purchaseOrder && <Row label="Purchase order">{contract.purchaseOrder}</Row>}
          </dl>
          {passed && (
            <p className="mt-3 flex gap-2 rounded-control bg-warning/10 px-3 py-2.5 text-sm text-[#7C2D12]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              The notice date has passed, so changes may need {vendor}'s agreement. Procurement can
              still ask.
            </p>
          )}
          {contract.documentUrl && (
            <Button asChild variant="outline" className="mt-4">
              <a href={contract.documentUrl} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Open contract PDF
              </a>
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
