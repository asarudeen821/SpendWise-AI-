import { useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ApprovalDetail } from '@/api/approvals';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDecision } from '@/hooks/useApprovals';
import { formatDayMonth } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { ApprovalSteps } from './ApprovalSteps';

interface Props {
  approval: ApprovalDetail;
  slug: string;
  onBack: (() => void) | null;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();

const ACTION_WORD: Record<string, string> = {
  approved: 'approved',
  'requested-changes': 'asked for changes',
  rejected: 'rejected',
  resubmitted: 'resubmitted',
  comment: 'commented',
};

export function ApprovalDetailPane({ approval: a, slug, onBack }: Props) {
  const decision = useDecision(a.id);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState({ id: a.id, text: '' });
  const [hint, setHint] = useState<'changes' | 'reject' | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  // A new approval starts with an empty note
  const note = draft.id === a.id ? draft.text : '';
  const trimmed = note.trim();
  const acting = a.yourTurn || a.canResubmit;

  const run = (kind: 'approve' | 'request-changes' | 'reject' | 'resubmit') =>
    decision.mutate(
      { kind, text: trimmed },
      {
        onSuccess: () => {
          setDraft({ id: a.id, text: '' });
          setHint(null);
          setConfirmReject(false);
        },
      },
    );

  const needNote = (kind: 'changes' | 'reject') => {
    setHint(kind);
    noteRef.current?.focus();
  };

  return (
    <Card className="p-5 sm:p-6">
      {onBack && (
        <Button variant="ghost" size="sm" className="-ml-3 mb-2" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> All approvals
        </Button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {a.ref} · suggested by {a.suggestedBy}
            {a.suggestedFor ? ` for ${a.suggestedFor}` : ''}
          </p>
          <h2 className="mt-0.5 font-heading text-xl font-semibold">{a.title}</h2>
        </div>
        <p className="font-heading text-xl font-semibold text-success">
          {formatINR(a.saving)} a year
        </p>
      </div>

      <div className="mt-4">
        <ApprovalSteps steps={a.steps} />
      </div>

      <dl className="mt-4 grid gap-3 rounded-control bg-background p-4 text-sm sm:grid-cols-3">
        <Fact label="What changes" value={a.whatChanges} />
        <Fact label="When" value={a.when} />
        <Fact label="Who is affected" value={a.affected} />
      </dl>

      <section aria-labelledby="said" className="mt-5">
        <h3 id="said" className="text-sm font-semibold">
          What people said
        </h3>
        {a.comments.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nobody has said anything yet.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {a.comments.map((c) => (
              <li key={c.id} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-success/10 text-[11px] font-semibold text-success"
                >
                  {initials(c.by)}
                </span>
                <div className="text-sm">
                  <p>
                    <strong className="font-semibold">{c.by}</strong>
                    <span className="text-muted-foreground">
                      {' '}
                      · {c.role} · {ACTION_WORD[c.action]} {formatDayMonth(c.at)}
                    </span>
                  </p>
                  <p>{c.text}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {a.status === 'changes' && a.changesRequest && (
        <p
          role="status"
          className="mt-5 rounded-control bg-warning/10 px-4 py-3 text-sm text-[#7C2D12]"
        >
          <strong className="font-semibold">Changes requested by {a.changesRequest.by}:</strong> “
          {a.changesRequest.note}”
        </p>
      )}
      {a.status === 'rejected' && a.rejection && (
        <p
          role="status"
          className="mt-5 flex gap-2 rounded-control bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold">Rejected and closed</strong> by {a.rejection.by}: “
            {a.rejection.reason}”
          </span>
        </p>
      )}
      {a.status === 'approved' && (
        <p
          role="status"
          className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control bg-success/10 px-4 py-3 text-sm text-success"
        >
          <span className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="size-4" aria-hidden="true" /> Approved
          </span>
          <Link
            to={paths.companyPage(slug, 'execution')}
            className="rounded-sm font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            See execution tasks
          </Link>
        </p>
      )}

      {a.yourTurn && (
        <p className="mt-5 rounded-control bg-warning/10 px-4 py-3 text-sm text-[#7C2D12]">
          <strong className="font-semibold">It's your turn.</strong>{' '}
          {a.nextApprover
            ? a.nextApprover.name
              ? `Approving sends this to ${a.nextApprover.name} in ${a.nextApprover.role}.`
              : `Approving sends this to ${a.nextApprover.role}.`
            : 'Approving finishes this and creates the execution tasks.'}
        </p>
      )}
      {!acting && a.status === 'open' && (
        <p className="mt-5 text-sm text-muted-foreground">
          Waiting on {a.steps.find((s) => s.state === 'current')?.person ?? 'the next person'}.
          You'll see it here when it moves.
        </p>
      )}

      {acting && (
        <div className="mt-4">
          <label htmlFor="approval-note" className="text-xs font-semibold">
            {hint === 'changes'
              ? 'Add a note'
              : hint === 'reject'
                ? 'Add a reason'
                : 'Add a note (optional)'}
          </label>
          <textarea
            id="approval-note"
            ref={noteRef}
            rows={3}
            value={note}
            onChange={(e) => {
              setDraft({ id: a.id, text: e.target.value });
              if (e.target.value.trim()) setHint(null);
            }}
            placeholder={
              a.yourTurn ? 'Anything the next person should know' : 'What did you change?'
            }
            aria-invalid={hint !== null}
            aria-describedby={hint ? 'note-hint' : undefined}
            className="mt-1.5 w-full rounded-control border border-input bg-card px-3 py-2 text-base placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 aria-[invalid=true]:border-danger sm:text-sm"
          />
          {hint && (
            <p
              id="note-hint"
              role="alert"
              className={
                hint === 'reject'
                  ? 'mt-1 text-xs font-medium text-danger'
                  : 'mt-1 text-xs font-medium text-warning'
              }
            >
              {hint === 'reject'
                ? 'Tell us why you are rejecting this. It closes the idea.'
                : 'Say what needs to change, so the owner knows what to fix.'}
            </p>
          )}
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:justify-end">
            {a.yourTurn ? (
              <>
                <Button
                  variant="outline"
                  className="text-danger"
                  disabled={decision.isPending}
                  onClick={() => (trimmed ? setConfirmReject(true) : needNote('reject'))}
                >
                  Reject
                </Button>
                <Button
                  variant="outline"
                  className="text-warning"
                  disabled={decision.isPending}
                  onClick={() => (trimmed ? run('request-changes') : needNote('changes'))}
                >
                  Ask for changes
                </Button>
                <Button disabled={decision.isPending} onClick={() => run('approve')}>
                  {decision.isPending ? 'Saving…' : 'Approve'}
                </Button>
              </>
            ) : (
              <Button disabled={decision.isPending} onClick={() => run('resubmit')}>
                {decision.isPending ? 'Saving…' : 'Revise and resubmit'}
              </Button>
            )}
          </div>
        </div>
      )}

      <Dialog open={confirmReject} onOpenChange={(o) => !decision.isPending && setConfirmReject(o)}>
        <DialogContent>
          <DialogTitle className="font-heading text-xl font-semibold">
            Reject this idea?
          </DialogTitle>
          <DialogDescription className="mt-1 text-muted-foreground">
            “{a.title}” will be closed with your reason. Nothing changes in the app.
          </DialogDescription>
          <p className="mt-3 rounded-control bg-background px-3 py-2 text-sm">{trimmed}</p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button variant="outline" disabled={decision.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              className="bg-danger hover:bg-danger/90"
              disabled={decision.isPending}
              onClick={() => run('reject')}
            >
              {decision.isPending ? 'Saving…' : 'Reject and close'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}
