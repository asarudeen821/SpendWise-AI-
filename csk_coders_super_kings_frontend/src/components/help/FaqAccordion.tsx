import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { HelpArticleSummary } from '@/api/help';
import { InlineError } from '@/components/common/InlineError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useHelpArticle } from '@/hooks/useHelp';
import { Markdown } from './Markdown';

interface FaqAccordionProps {
  faqs: HelpArticleSummary[];
  /** A search is active: open every matching question. */
  isFiltered: boolean;
}

/** The answer is the article body, loaded the first time its question is opened. */
function FaqAnswer({ slug, id }: { slug: string; id: string }) {
  const { data, isPending, isError, refetch } = useHelpArticle(slug);
  return (
    <div id={id} className="mt-2.5 pr-6">
      {isPending ? (
        <div className="grid gap-2" aria-label="Loading answer">
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      ) : isError ? (
        <InlineError message="We couldn't load this answer." onRetry={() => void refetch()} />
      ) : (
        <Markdown source={data.body} />
      )}
    </div>
  );
}

/** New results: open them all when searching, otherwise just the first. */
const defaultOpen = (faqs: HelpArticleSummary[], isFiltered: boolean) =>
  new Set((isFiltered ? faqs : faqs.slice(0, 1)).map((f) => f.slug));

export function FaqAccordion({ faqs, isFiltered }: FaqAccordionProps) {
  // What the user opened or closed, for this exact list. A new list starts from the default again.
  const listKey = `${isFiltered ? 'search' : 'all'}:${faqs.map((f) => f.slug).join('|')}`;
  const [toggled, setToggled] = useState<{ key: string; open: Set<string> } | null>(null);
  const openIds = toggled?.key === listKey ? toggled.open : defaultOpen(faqs, isFiltered);

  if (faqs.length === 0) return null;

  const toggle = (slug: string) => {
    const next = new Set(openIds);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    setToggled({ key: listKey, open: next });
  };

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-foreground">Common questions</h2>
      <div className="mt-3 divide-y divide-border">
        {faqs.map((faq) => {
          const isOpen = openIds.has(faq.slug);
          const panelId = `faq-${faq.slug}-panel`;
          return (
            <div key={faq.slug} className="py-3.5 first:pt-2 last:pb-1">
              <h3>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(faq.slug)}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 rounded text-left text-sm font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{faq.title}</span>
                  {isOpen ? (
                    <Minus className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <Plus className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  )}
                </button>
              </h3>
              {isOpen && <FaqAnswer slug={faq.slug} id={panelId} />}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
