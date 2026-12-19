import {
  AppWindow,
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  FileText,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  Plug,
  Receipt,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { NavCountKey } from '@/api/dashboard';

export interface NavItem {
  /** Last part of the URL: /m/acme/<page> */
  page: string;
  label: string;
  icon: LucideIcon;
  /** Key into the summary's navCounts. */
  countKey?: NavCountKey;
  /** Fixed text badge, e.g. "AI". */
  tag?: string;
}

/** Left sidebar, in the order from the design board. */
export const NAV_ITEMS: NavItem[] = [
  { page: 'overview', label: 'Overview', icon: LayoutDashboard },
  { page: 'ask', label: 'Ask SpendWise', icon: Sparkles, tag: 'AI' },
  { page: 'subscriptions', label: 'Subscriptions', icon: Receipt, countKey: 'subscriptions' },
  { page: 'applications', label: 'Applications', icon: AppWindow, countKey: 'applications' },
  { page: 'vendors', label: 'Vendors', icon: Building2, countKey: 'vendors' },
  { page: 'contracts', label: 'Contracts', icon: FileText, countKey: 'contracts' },
  { page: 'licences', label: 'Licences', icon: KeyRound, countKey: 'licences' },
  { page: 'people', label: 'People', icon: Users, countKey: 'people' },
  { page: 'usage', label: 'Usage analytics', icon: BarChart3 },
  { page: 'savings-ideas', label: 'Recommendations', icon: Lightbulb, countKey: 'recommendations' },
  { page: 'approvals', label: 'Approvals', icon: BadgeCheck, countKey: 'approvals' },
  { page: 'execution', label: 'Execution', icon: Wrench, countKey: 'execution' },
  { page: 'renewals', label: 'Renewals', icon: CalendarClock, countKey: 'renewals' },
  { page: 'integrations', label: 'Integrations', icon: Plug, countKey: 'integrations' },
  { page: 'reports', label: 'Reports & alerts', icon: Bell },
];

/** Every page name under /m/:slug, with the title shown while a page is still to be built. */
export const PAGE_TITLES: Record<string, string> = {
  ...Object.fromEntries(
    NAV_ITEMS.map((n) => [n.page, n.page === 'savings-ideas' ? 'Savings ideas' : n.label]),
  ),
  settings: 'Settings',
};
