import { X } from 'lucide-react';
import type { HelpArticleSummary } from '@/api/help';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useHelpArticle } from '@/hooks/useHelp';
import { Markdown } from './Markdown';

interface GuideArticleModalProps {
  guide: HelpArticleSummary | null;
  guides?: HelpArticleSummary[];
  onSelectGuide?: (guide: HelpArticleSummary) => void;
  onClose: () => void;
}

/** One guide in a window: loads the full body, with Previous / Next through the guides. */
export function GuideArticleModal({
  guide,
  guides = [],
  onSelectGuide,
  onClose,
}: GuideArticleModalProps) {
  const { data, isPending, isError, refetch } = useHelpArticle(guide?.slug ?? null);

  const currentIndex = guide ? guides.findIndex((g) => g.slug === guide.slug) : -1;
  const prevGuide = currentIndex > 0 ? guides[currentIndex - 1] : undefined;
  const nextGuide =
    currentIndex >= 0 && currentIndex < guides.length - 1 ? guides[currentIndex + 1] : undefined;

  return (
    <Dialog open={guide !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        {guide && (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                {currentIndex >= 0 && (
                  <span className="inline-grid size-7 place-items-center rounded-md border border-border bg-background text-xs font-semibold text-foreground">
                    {currentIndex + 1}
                  </span>
                )}
                <span className="text-xs font-medium text-muted-foreground">
                  {guide.minutes} min read
                </span>
              </div>
              <DialogClose
                aria-label="Close guide"
                className="grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </DialogClose>
            </div>

            <DialogTitle className="mt-3 font-heading text-xl font-semibold text-foreground">
              {guide.title}
            </DialogTitle>
            <DialogDescription className="sr-only">{guide.excerpt}</DialogDescription>

            <div className="mt-4" aria-busy={isPending}>
              {isPending ? (
                <div className="grid gap-2" aria-label="Loading guide">
                  <Skeleton className="h-4" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ) : isError ? (
                <InlineError
                  message="We couldn't load this guide."
                  onRetry={() => void refetch()}
                />
              ) : (
                <Markdown source={data.body} />
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {prevGuide && onSelectGuide && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectGuide(prevGuide)}
                  >
                    Previous
                  </Button>
                )}
                {nextGuide && onSelectGuide && (
                  <Button type="button" size="sm" onClick={() => onSelectGuide(nextGuide)}>
                    Next: {nextGuide.title}
                  </Button>
                )}
              </div>
              <DialogClose asChild>
                <Button type="button" variant="outline" size="sm">
                  Done
                </Button>
              </DialogClose>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
