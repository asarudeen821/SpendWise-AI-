import { ArrowRight } from 'lucide-react';
import type { HelpArticleSummary } from '@/api/help';
import { SpotlightCard } from '@/components/design/SpotlightCard';

interface GettingStartedGridProps {
  guides: HelpArticleSummary[];
  onSelectGuide: (guide: HelpArticleSummary) => void;
  onRestartTour: () => void;
}

/** The guides, numbered in the order the server returns them (front matter `order`). */
export function GettingStartedGrid({
  guides,
  onSelectGuide,
  onRestartTour,
}: GettingStartedGridProps) {
  if (guides.length === 0) return null;

  return (
    <section aria-labelledby="getting-started-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="getting-started-heading" className="text-base font-semibold text-foreground">
          Get started in a few minutes
        </h2>
        <button
          type="button"
          onClick={onRestartTour}
          className="cursor-pointer rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Take the guided tour again
        </button>
      </div>

      <div className="sw-stagger mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {guides.map((guide, index) => (
          <button
            key={guide.slug}
            type="button"
            onClick={() => onSelectGuide(guide)}
            className="group cursor-pointer rounded-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SpotlightCard tile className="sw-lift flex h-full flex-col justify-between p-4">
              <div>
                <span className="inline-grid size-7 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 text-xs font-semibold text-white shadow-[0_4px_10px_-4px_rgba(110, 72, 72,0.6)]">
                  {index + 1}
                </span>
                <h3 className="mt-3 text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                  {guide.title}
                </h3>
                <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                  {guide.excerpt}
                </p>
              </div>
              <p className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                {guide.minutes} min read
                <ArrowRight
                  className="size-3.5 -translate-x-1 text-primary opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </p>
            </SpotlightCard>
          </button>
        ))}
      </div>
    </section>
  );
}
