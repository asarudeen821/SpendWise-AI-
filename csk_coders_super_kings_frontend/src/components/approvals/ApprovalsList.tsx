import type { ApprovalGroup, ApprovalsResponse } from '@/api/approvals';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';

const GROUPS: { key: ApprovalGroup; label: string }[] = [
  { key: 'waiting-on-you', label: 'Waiting on you' },
  { key: 'changes-requested', label: 'Changes requested' },
  { key: 'someone-else', label: 'With someone else' },
  { key: 'closed', label: 'Closed' },
];

interface Props {
  data: ApprovalsResponse;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function ApprovalsList({ data, selectedId, onSelect }: Props) {
  return (
    // Redesign: the request queue is an AnimatedList (framed tiles that slide in)
    <div className="sw-alist">
      <nav aria-label="Approvals">
        {GROUPS.filter((g) => data.counts[g.key] > 0).map((g) => (
          <section key={g.key} aria-labelledby={`grp-${g.key}`}>
            <h2 id={`grp-${g.key}`} className="sw-alist-group">
              {g.label} · {data.counts[g.key]}
            </h2>
            <ul className="sw-alist-items">
              {data.items
                .filter((i) => i.group === g.key)
                .map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      aria-current={i.id === selectedId ? 'true' : undefined}
                      onClick={() => onSelect(i.id)}
                      className={cn(
                        'sw-alist-item flex w-full items-start justify-between gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{i.title}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {i.ref} · {i.statusLabel}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold">{formatINR(i.saving)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
