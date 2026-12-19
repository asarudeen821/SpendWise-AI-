import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { fetchHelpArticle, fetchHelpLibrary, helpKeys } from '@/api/help';

/** Help content is the same for every company and changes only on deploy. */
const HELP_STALE_MS = 10 * 60 * 1000;

/** Guides, FAQs and glossary matching `q`. Keeps the last results on screen while a new search loads. */
export function useHelpLibrary(q: string) {
  return useQuery({
    queryKey: helpKeys.library(q),
    queryFn: () => fetchHelpLibrary(q),
    staleTime: HELP_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** One article's full body. Pass null to wait (e.g. until an FAQ is opened). */
export function useHelpArticle(slug: string | null) {
  return useQuery({
    queryKey: helpKeys.article(slug ?? ''),
    queryFn: () => fetchHelpArticle(slug!),
    enabled: slug !== null,
    staleTime: HELP_STALE_MS,
  });
}

/** Full bodies for several articles at once (the glossary card). */
export function useHelpArticles(slugs: string[]) {
  return useQueries({
    queries: slugs.map((slug) => ({
      queryKey: helpKeys.article(slug),
      queryFn: () => fetchHelpArticle(slug),
      staleTime: HELP_STALE_MS,
    })),
  });
}
