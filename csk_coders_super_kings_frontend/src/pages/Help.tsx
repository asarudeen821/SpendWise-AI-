import { useEffect, useRef, useState } from 'react';
import { AlertCircle, SearchX } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '@/api/api';
import type { HelpArticleSummary } from '@/api/help';
import { ContactCard } from '@/components/help/ContactAndStatusCards';
import { FaqAccordion } from '@/components/help/FaqAccordion';
import { GettingStartedGrid } from '@/components/help/GettingStartedGrid';
import { GlossaryCard } from '@/components/help/GlossaryCard';
import { GuideArticleModal } from '@/components/help/GuideArticleModal';
import { HelpHero } from '@/components/help/HelpHero';
import { HelpSkeleton } from '@/components/help/HelpSkeleton';
import { ShortcutsCard } from '@/components/help/ShortcutsCard';
import { SupportTicketForm } from '@/components/help/SupportTicketForm';
import { AppFrame, NoCompanyFrame } from '@/components/layout/AppFrame';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useHelpLibrary } from '@/hooks/useHelp';
import { useSession } from '@/hooks/useSession';
import { HELP_SHORTCUTS, POPULAR_HELP_SEARCHES } from '@/lib/helpStatic';
import { helpCameFrom, paths } from '@/lib/paths';
import { getLastCompanySlug, session } from '@/lib/session';

/** "G then O" / "G then A" jump to these company pages. */
const GO_KEYS: Record<string, string> = { o: 'overview', a: 'approvals' };

/**
 * Help & support (/help). Signed-in users; a company is optional. With a company it sits in
 * the same shell as every company page (sidebar + top bar), so the user keeps their place.
 */
export default function Help() {
  useDocumentTitle('Help & support');
  const navigate = useNavigate();
  const location = useLocation();
  const { user, memberships } = useSession();

  const [searchText, setSearchText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedGuide, setSelectedGuide] = useState<HelpArticleSummary | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const lastSlug = getLastCompanySlug();
  const activeMembership = memberships.find((m) => m.slug === lastSlug) ?? memberships[0];

  // The company in the top bar is the one sent as X-Merchant-Id (notifications, support tickets)
  useEffect(() => {
    session.setCompany(activeMembership?.companyId ?? null);
  }, [activeMembership?.companyId]);

  const firstName = user?.name.trim().split(/\s+/)[0] || 'there';

  // Debounce the query sent to GET /api/help/articles?q=
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchText), 200);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  // Ctrl+K / Cmd+K focuses the help search; G then O / G then A open Overview / Approvals
  useEffect(() => {
    let awaitingGo = false;
    let goTimer: number | undefined;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;
      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      const page = GO_KEYS[key];
      if (awaitingGo && page && activeMembership) {
        awaitingGo = false;
        window.clearTimeout(goTimer);
        navigate(paths.companyPage(activeMembership.slug, page));
        return;
      }

      if (key === 'g') {
        awaitingGo = true;
        window.clearTimeout(goTimer);
        goTimer = window.setTimeout(() => {
          awaitingGo = false;
        }, 800);
      } else {
        awaitingGo = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(goTimer);
    };
  }, [activeMembership, navigate]);

  const { data, isPending, isError, error, refetch, isFetching } = useHelpLibrary(debouncedQuery);

  const query = debouncedQuery.trim();
  const hasSearch = query.length > 0;
  const noResults =
    data !== undefined &&
    data.guides.length === 0 &&
    data.faqs.length === 0 &&
    data.glossary.length === 0;

  const errorMessage =
    error instanceof ApiError ? error.message : 'We could not load help articles right now.';

  const content = (
    <>
      <HelpHero
        firstName={firstName}
        query={searchText}
        onQueryChange={setSearchText}
        popularQueries={[...POPULAR_HELP_SEARCHES]}
        searchInputRef={searchInputRef}
      />

      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-8">
        {/* Announce result changes to screen readers */}
        <p className="sr-only" role="status" aria-live="polite">
          {hasSearch && data
            ? `${data.guides.length + data.faqs.length + data.glossary.length} help articles match ${query}`
            : ''}
        </p>

        {isPending ? (
          <HelpSkeleton />
        ) : (
          <div className="grid gap-6" aria-busy={isFetching}>
            {isError ? (
              <Card className="p-6" role="alert">
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <AlertCircle
                      className="mt-0.5 size-5 shrink-0 text-danger"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="text-base font-semibold text-foreground">
                        Unable to load help articles
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">{errorMessage}</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void refetch()}
                    disabled={isFetching}
                  >
                    Try again
                  </Button>
                </div>
              </Card>
            ) : noResults ? (
              <Card className="p-6 text-center">
                <SearchX className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
                <h2 className="mt-3 text-base font-semibold text-foreground">
                  No help articles match &ldquo;{query}&rdquo;
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try another word, or send us a message below.
                </p>
                <div className="mt-4">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSearchText('')}
                  >
                    Clear search
                  </Button>
                </div>
              </Card>
            ) : (
              <GettingStartedGrid
                guides={data?.guides ?? []}
                onSelectGuide={setSelectedGuide}
                onRestartTour={() => setSelectedGuide(data?.guides[0] ?? null)}
              />
            )}

            {/* The support form and contact details stay usable even when articles fail to load */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
              <div className="sw-stagger grid gap-6">
                <FaqAccordion faqs={data?.faqs ?? []} isFiltered={hasSearch} />
                <SupportTicketForm
                  companyName={activeMembership?.name}
                  fromPath={helpCameFrom(location.state) ?? location.pathname}
                />
              </div>

              <div className="sw-stagger grid gap-6">
                <GlossaryCard items={data?.glossary ?? []} />
                <ShortcutsCard shortcuts={HELP_SHORTCUTS} />
                <ContactCard />
              </div>
            </div>
          </div>
        )}
      </main>

      <GuideArticleModal
        guide={selectedGuide}
        guides={data?.guides}
        onSelectGuide={setSelectedGuide}
        onClose={() => setSelectedGuide(null)}
      />
    </>
  );

  return activeMembership ? (
    <AppFrame company={activeMembership} searchShortcut={false}>
      {content}
    </AppFrame>
  ) : (
    <NoCompanyFrame>{content}</NoCompanyFrame>
  );
}
