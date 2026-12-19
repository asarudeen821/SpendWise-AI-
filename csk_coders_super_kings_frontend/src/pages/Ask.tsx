import { useCallback, useEffect, useState } from 'react';
import { History, Sparkles } from 'lucide-react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { ChatEmpty } from '@/components/assistant/ChatEmpty';
import { Composer } from '@/components/assistant/Composer';
import { ConversationList } from '@/components/assistant/ConversationList';
import { MessageList } from '@/components/assistant/MessageList';
import { Drawer } from '@/components/common/Drawer';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsk } from '@/hooks/useAsk';
import { useConversation } from '@/hooks/useAssistantQueries';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useFeedback } from '@/hooks/useFeedback';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** /m/:merchantSlug/ask and /ask/:conversationId: Ask SpendWise. Every role may ask; it only reads. */
export default function Ask() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  const { conversationId: routeId } = useParams();
  const navigate = useNavigate();
  const chat = useAsk(company.slug);
  const giveFeedback = useFeedback(chat.setFeedback);
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  useDocumentTitle(`Ask SpendWise · ${company.name}`);

  // Opening a past conversation from the list or a link
  const needsLoad = routeId !== undefined && routeId !== chat.conversationId;
  const conversation = useConversation(needsLoad ? routeId : undefined);
  const { load, reset } = chat;
  useEffect(() => {
    if (needsLoad && conversation.data && !conversation.isFetching) load(conversation.data);
  }, [needsLoad, conversation.data, conversation.isFetching, load]);

  // Back to /ask (e.g. browser Back): show a fresh conversation
  useEffect(() => {
    if (routeId === undefined && chat.conversationId !== undefined && !chat.busy) reset();
  }, [routeId, chat.conversationId, chat.busy, reset]);

  const startNew = useCallback(() => {
    reset();
    setHistoryOpen(false);
    navigate(paths.ask(company.slug));
  }, [reset, navigate, company.slug]);

  const firstName = user?.name.split(' ')[0];

  let body;
  let empty = false;
  if (needsLoad && conversation.isError) {
    body = (
      <div className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6">
        <InlineError
          message="Couldn't open this conversation."
          onRetry={() => void conversation.refetch()}
        />
      </div>
    );
  } else if (needsLoad) {
    body = (
      <div
        role="status"
        aria-label="Loading conversation"
        className="mx-auto grid w-full max-w-[1120px] gap-5 px-4 py-6 sm:px-6"
      >
        <Skeleton className="h-12 w-72 max-w-[85%] justify-self-end rounded-xl" />
        <Skeleton className="h-48 w-full max-w-[780px] rounded-card" />
      </div>
    );
  } else if (chat.messages.length === 0) {
    empty = true;
    body = <ChatEmpty firstName={firstName} onAsk={chat.ask} disabled={chat.busy} />;
  } else {
    body = (
      <MessageList
        messages={chat.messages}
        busy={chat.busy}
        companySlug={company.slug}
        onAsk={chat.ask}
        onRetry={chat.retry}
        onFeedback={giveFeedback}
      />
    );
  }

  return (
    <div className="flex min-h-full flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-4 border-b border-border bg-card px-4 py-4 sm:px-8 sm:py-6">
          <span
            aria-hidden="true"
            className="grid size-12 shrink-0 place-items-center rounded-card bg-brand-navy text-white"
          >
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 flex-[1_1_260px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-heading text-[26px] font-semibold leading-tight">
                Ask SpendWise
              </h1>
              {/* Shortcut hint (Alt + Space opens Ask from any page; see useAskShortcut) */}
              <span
                aria-hidden="true"
                className="hidden items-center gap-1 text-xs text-muted-foreground sm:inline-flex"
              >
                <kbd className="sw-kbd">Alt</kbd>+<kbd className="sw-kbd">Space</kbd>
              </span>
            </div>
            <p className="text-[15px] text-muted-foreground">
              Ask in plain words. Answers use only {company.name}'s data and show where each number
              comes from.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="xl:hidden"
              onClick={() => setHistoryOpen(true)}
              aria-label="Past conversations"
            >
              <History aria-hidden="true" />
              <span className="hidden sm:inline">Past conversations</span>
            </Button>
            <Button variant="outline" onClick={startNew}>
              New conversation
            </Button>
          </div>
        </header>

        {/* relative + isolate: the empty state's particle field fills this area, behind the text */}
        <main className={cn('relative isolate flex-1', empty && 'flex flex-col')}>{body}</main>

        <Composer busy={chat.busy} onAsk={chat.ask} onStop={chat.stop} />
      </div>

      <aside
        aria-label="Past conversations"
        className="hidden w-[280px] shrink-0 self-start border-l border-border bg-card xl:sticky xl:top-0 xl:block xl:max-h-dvh xl:min-h-dvh xl:overflow-y-auto"
      >
        <h2 className="px-5 pt-6 pb-2 text-[13px] font-semibold text-muted-foreground">
          Past conversations
        </h2>
        <ConversationList companySlug={company.slug} onNew={startNew} />
      </aside>

      <Drawer open={historyOpen} onClose={closeHistory} title="Past conversations" side="right">
        <ConversationList companySlug={company.slug} onNew={startNew} onNavigate={closeHistory} />
      </Drawer>
    </div>
  );
}
