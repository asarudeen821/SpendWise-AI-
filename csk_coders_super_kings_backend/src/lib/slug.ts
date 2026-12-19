// Slugs that must never be handed to a company (they could shadow routes / look official).
const RESERVED = new Set(['api', 'www', 'app', 'admin', 'platform', 'auth', 'login', 'signup', 'static', 'assets', 'help', 'support']);

/** "Café & Co.!" -> "cafe-co". Lowercase a-z0-9 and single dashes, max 40 chars. */
export function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return base || 'company';
}

/**
 * First free slug: base, base-2, base-3, ... `taken` is every existing slug equal to the base
 * or of the form base-<n>. Reserved words count as taken, so "api" becomes "api-2".
 */
export function nextSlug(base: string, taken: string[]): string {
  const used = new Set(taken);
  const isFree = (s: string) => !used.has(s) && !(s === base && RESERVED.has(base));
  if (isFree(base)) return base;
  for (let n = 2; ; n++) if (isFree(`${base}-${n}`)) return `${base}-${n}`;
}
