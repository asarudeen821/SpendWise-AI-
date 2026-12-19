import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type { VendorBrief as Brief } from '@/api/vendors';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useRefreshVendorBrief, useVendorBrief } from '@/hooks/useVendors';
import { cn } from '@/lib/utils';
import { failureText } from './vendorFormat';

const SOURCE_LABEL: Record<Brief['source'], string> = {
  gemini: 'Written by Gemini from your figures',
  groq: 'Written by Groq from your figures',
  rules: 'From your figures',
};

/** "Before you talk to them": a short AI tip, with its own loading and error states. */
export function VendorBrief({ vendorId, canRefresh }: { vendorId: string; canRefresh: boolean }) {
  const brief = useVendorBrief(vendorId);
  const refresh = useRefreshVendorBrief(vendorId);

  return (
    <section
      aria-label="Before you talk to them"
      aria-busy={brief.isPending || refresh.isPending}
      className="rounded-control bg-primary/[0.07] px-4 py-3"
    >
      {brief.isPending ? (
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton className="h-3.5 w-full bg-primary/15" />
          <Skeleton className="h-3.5 w-2/3 bg-primary/15" />
        </div>
      ) : brief.isError ? (
        <div role="alert" className="text-sm">
          <p>
            <span className="font-semibold">Before you talk to them:</span> we couldn't write this
            tip just now.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void brief.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <>
          <p className={cn('text-sm leading-relaxed', refresh.isPending && 'opacity-60')}>
            <span className="font-semibold">Before you talk to them:</span> {brief.data.text}
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{SOURCE_LABEL[brief.data.source]}</p>
            {canRefresh && (
              <button
                type="button"
                aria-label="Write a new tip"
                title="Write a new tip"
                disabled={refresh.isPending}
                onClick={() =>
                  refresh.mutate(undefined, {
                    onSuccess: () => toast.success('New tip written'),
                    onError: (e) => toast.error(failureText(e)),
                  })
                }
                className="grid size-10 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <RefreshCw
                  className={cn(
                    'size-4',
                    refresh.isPending && 'animate-spin motion-reduce:animate-none',
                  )}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
