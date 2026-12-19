import type { NavCounts } from '@/api/nav';
import type { NavItem } from '@/lib/navItems';

/** "AI", "4,180", "1 issue"; nothing for zero or while loading. Counts come from GET /api/nav/counts. */
export function badgeFor(
  { countKey, tag }: NavItem,
  counts: NavCounts | undefined,
): string | undefined {
  if (tag) return tag;
  if (!countKey) return undefined;
  if (countKey === 'integrations') {
    const n = counts?.integrationIssues;
    return n ? `${n.toLocaleString('en-IN')} ${n === 1 ? 'issue' : 'issues'}` : undefined;
  }
  const n = counts?.[countKey];
  return n ? n.toLocaleString('en-IN') : undefined;
}
