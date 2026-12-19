import type { HelpArticleSummary } from '@/api/help';
import { Card } from '@/components/ui/card';
import { useHelpArticles } from '@/hooks/useHelp';
import { Markdown } from './Markdown';

interface GlossaryCardProps {
  items: HelpArticleSummary[];
}

/**
 * Glossary terms with their full definitions. Each definition is loaded from the article;
 * until it arrives (or if it fails) the list excerpt is shown, so the card never sits empty.
 */
export function GlossaryCard({ items }: GlossaryCardProps) {
  const bodies = useHelpArticles(items.map((i) => i.slug));

  if (items.length === 0) return null;

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-foreground">What the words mean</h2>
      <dl className="mt-4 grid gap-3.5">
        {items.map((item, i) => {
          const body = bodies[i]?.data?.body;
          return (
            <div key={item.slug}>
              <dt className="text-sm font-semibold text-foreground">{item.title}</dt>
              <dd className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {body ? <Markdown source={body} className="gap-1.5 text-xs" /> : item.excerpt}
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
