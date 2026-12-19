import { useState } from 'react';
import { Lightbulb } from 'lucide-react';
import type { SubscriptionDetail } from '@/api/subscriptionDetail';
import { StarBorder } from '@/components/design/StarBorder';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSendForApproval } from '@/hooks/useSubscriptionDetail';

/** "Send for approval" is hidden for roles that cannot edit this app. */
export function SuggestionBanner({ app, canSend }: { app: SubscriptionDetail; canSend: boolean }) {
  const [why, setWhy] = useState(false);
  const send = useSendForApproval(app.id);
  const s = app.suggestion;
  if (!s) return null;
  const pending = s.approval === 'PENDING';

  return (
    <Card
      id="suggestion"
      className="sw-fade scroll-mt-4 rounded-2xl border-2 border-[#e6d0cd] bg-[#faf6f5] p-5 text-brand-navy"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Lightbulb className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Our suggestion
            </p>
            <p className="mt-1 font-semibold">{s.title}</p>
            <button
              type="button"
              onClick={() => setWhy(true)}
              className="mt-1 rounded-sm text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              How do we know this?
            </button>
          </div>
        </div>
        {canSend &&
          (pending ? (
            <span className="rounded-full bg-warning/10 px-3 py-1.5 text-sm font-semibold text-warning">
              Waiting for approval
            </span>
          ) : (
            <StarBorder>
              <Button onClick={() => send.mutate()} disabled={send.isPending}>
                {send.isPending ? 'Sending…' : 'Send for approval'}
              </Button>
            </StarBorder>
          ))}
      </div>
      <Dialog open={why} onOpenChange={setWhy}>
        <DialogContent>
          <DialogTitle className="font-heading text-xl font-semibold">
            How do we know this?
          </DialogTitle>
          <DialogDescription className="mt-1 text-muted-foreground">
            What we looked at for {app.name}:
          </DialogDescription>
          <ul className="mt-4 grid list-disc gap-2 pl-5 text-sm">
            {s.evidence.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="mt-6 flex justify-end">
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
