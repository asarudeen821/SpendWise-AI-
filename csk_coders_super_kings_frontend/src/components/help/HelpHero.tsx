import { Search, Sparkles, X } from 'lucide-react';
import { AuroraBackground, DotGridBackground } from '@/components/design/Backgrounds';
import { ParticleText } from '@/components/design/ParticleText';
import { cn } from '@/lib/utils';

interface HelpHeroProps {
  firstName: string;
  query: string;
  onQueryChange: (value: string) => void;
  popularQueries: string[];
  searchInputRef?: React.RefObject<HTMLInputElement>;
}

export function HelpHero({
  firstName,
  query,
  onQueryChange,
  popularQueries,
  searchInputRef,
}: HelpHeroProps) {
  return (
    <section
      aria-labelledby="help-hero-heading"
      className="sw-helphero bg-brand-navy py-8 text-white sm:py-10"
    >
      <AuroraBackground />
      <DotGridBackground />
      {/* Background only: the brand name in particles on the empty right side (wide screens).
          Under the text, never takes clicks; hidden from screen readers. Styles: design.css */}
      <div aria-hidden="true" className="sw-bg sw-hero-particles hidden xl:block">
        <ParticleText
          text="SpendWise"
          decorative
          pointerTarget="window"
          particleSize={2}
          density={4}
          color="#d2ada8"
          highlightColor="#fed7a5"
          highlightMode="motion"
          shape="circle"
          intro="gather"
          scatter={180}
          gatherDuration={1600}
          stagger={420}
          clickBurst
          burstStrength={1}
          pointerRepel={40}
          repelRadius={120}
          idleDrift={0.7}
          trigger="hover"
          fontSize={112}
          fontWeight={700}
          fontFamily="'Space Grotesk', 'Inter', sans-serif"
          glow
        />
      </div>
      {/* Same width and padding as the content below, so the hero and the cards line up */}
      <div className="sw-stagger mx-auto max-w-5xl px-4 sm:px-8">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-100">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Help centre
        </p>

        <h1
          id="help-hero-heading"
          className="mt-3 font-heading text-[28px] font-semibold leading-tight tracking-tight text-white sm:text-[32px]"
        >
          How can we help, <span className="sw-gradient-text">{firstName}</span>?
        </h1>
        <p className="mt-1.5 text-sm text-indigo-100/80">
          Guides, quick answers and a real person when you need one.
        </p>

        <div className="sw-hero-search relative mt-5 max-w-xl">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder='Search help, e.g. "notice date" or "import a spreadsheet"'
            aria-label="Search help articles"
            className={cn(
              'h-12 w-full rounded-xl border border-transparent bg-white pl-11 pr-11 text-sm text-foreground sm:pr-20',
              'placeholder:text-muted-foreground/80',
              'focus-visible:outline-none',
            )}
          />
          {query ? (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : (
            // Ctrl K focuses this box (see the Help page's keyboard shortcuts)
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 sm:flex"
            >
              <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
                Ctrl
              </kbd>
              <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
                K
              </kbd>
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-white/75">Popular:</span>
          {popularQueries.map((term) => {
            const isActive = query.trim().toLowerCase() === term.toLowerCase();
            return (
              <button
                key={term}
                type="button"
                onClick={() => onQueryChange(isActive ? '' : term)}
                className={cn(
                  'sw-glass-chip rounded-full border px-3 py-1 text-xs font-medium cursor-pointer',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
                  isActive
                    ? 'border-white bg-white text-brand-navy'
                    : 'border-white/25 bg-white/10 text-white hover:border-white/40 hover:bg-white/20',
                )}
              >
                {term}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
