import { useEffect, useRef } from 'react';
import type { Feedback } from '@/api/assistant';
import type { ChatMessage } from '@/hooks/useAsk';
import { AnswerCard } from './AnswerCard';
import { QuestionChip } from './QuestionChip';

interface MessageListProps {
  messages: ChatMessage[];
  busy: boolean;
  companySlug: string;
  onAsk: (question: string) => void;
  onRetry: (answerId: string) => void;
  onFeedback: (answerId: string, previous: Feedback, next: Feedback) => void;
}

/** The conversation, oldest first, plus "You could also ask" under the latest finished answer. */
export function MessageList({
  messages,
  busy,
  companySlug,
  onAsk,
  onRetry,
  onFeedback,
}: MessageListProps) {
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow new text only while the reader is at the bottom
  useEffect(() => {
    const el = end.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      pinned.current = entry?.isIntersecting ?? true;
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages]);

  const last = messages[messages.length - 1];
  const followUps = last?.role === 'assistant' && last.state === 'done' ? last.suggestions : [];

  return (
    <div className="mx-auto grid w-full max-w-[1120px] gap-5 px-4 py-6 sm:px-6">
      <div role="log" aria-label="Conversation" aria-busy={busy} className="grid gap-5">
        {messages.map((m) =>
          m.role === 'user' ? (
            <p
              key={m.id}
              className="max-w-[85%] justify-self-end rounded-xl bg-brand-navy px-5 py-3 text-[15px] font-medium whitespace-pre-line text-white"
            >
              <span className="sr-only">You asked: </span>
              {m.text}
            </p>
          ) : (
            <AnswerCard
              key={m.id}
              answer={m}
              companySlug={companySlug}
              onRetry={onRetry}
              onFeedback={onFeedback}
            />
          ),
        )}
      </div>

      {followUps.length > 0 ? (
        <div className="grid gap-3">
          <p className="text-[13px] font-medium text-muted-foreground">You could also ask</p>
          <ul aria-label="You could also ask" className="flex flex-wrap gap-3">
            {followUps.map((q) => (
              <li key={q}>
                <QuestionChip onClick={() => onAsk(q)} disabled={busy}>
                  {q}
                </QuestionChip>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div ref={end} />
    </div>
  );
}
