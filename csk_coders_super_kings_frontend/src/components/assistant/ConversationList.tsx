import { Plus } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { Skeleton } from '@/components/ui/skeleton';
import { useConversations } from '@/hooks/useAssistantQueries';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

interface ConversationListProps {
  companySlug: string;
  onNew: () => void;
  onNavigate?: () => void;
}

/** Past conversations, newest first. */
export function ConversationList({ companySlug, onNew, onNavigate }: ConversationListProps) {
  const { data, isPending, isError, refetch } = useConversations();

  if (isPending) {
    return (
      <div role="status" aria-label="Loading conversations" className="grid gap-3 p-3">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-3">
        <InlineError message="Couldn't load your conversations." onRetry={() => void refetch()} />
      </div>
    );
  }

  if (data.items.length === 0) {
    return (
      <EmptyState
        title="No conversations yet"
        body="Your questions and SpendWise's answers will be kept here."
        action={
          <button
            type="button"
            onClick={onNew}
            className="inline-flex min-h-10 items-center gap-1 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4" aria-hidden="true" /> Ask your first question
          </button>
        }
      />
    );
  }

  return (
    <ul className="grid gap-1 p-2">
      {data.items.map((c) => (
        <li key={c.id}>
          <NavLink
            to={paths.ask(companySlug, c.id)}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'block rounded-control px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive ? 'bg-primary/10 text-primary' : 'hover:bg-background',
              )
            }
          >
            <span className="block truncate font-medium">{c.title}</span>
            <span className="block text-[13px] text-muted-foreground">
              {formatDate(c.updatedAt)}
            </span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}
