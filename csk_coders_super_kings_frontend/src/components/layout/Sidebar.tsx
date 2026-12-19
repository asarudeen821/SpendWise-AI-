import { ChevronLeft, HelpCircle, LogOut, Settings } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { useNavCounts } from '@/hooks/useAssistantQueries';
import { useHelpLinkState } from '@/hooks/useHelpLinkState';
import { useSignOut } from '@/hooks/useSignOut';
import { NAV_ITEMS, type NavItem } from '@/lib/navItems';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { CompanySwitcher } from './CompanySwitcher';
import { badgeFor } from './navBadge';

const rowClass =
  'sw-navlink sw-rail-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fed7a5]';

/**
 * Section headings for the nav (looks only). Pages keep the order of NAV_ITEMS; each heading
 * starts at its first page, so a page added later simply joins the section above it.
 */
const SECTION_STARTS: Record<string, string> = {
  overview: 'Main',
  subscriptions: 'Spend',
  'savings-ideas': 'Savings',
  integrations: 'Workspace',
};

/** Badge colour: red for decisions waiting, orange for a problem, the AI tag, plain for counts. */
function badgeTone({ countKey, tag }: NavItem): 'alert' | 'warn' | 'ai' | 'count' {
  if (tag) return 'ai';
  if (countKey === 'approvals') return 'alert';
  if (countKey === 'integrations') return 'warn';
  return 'count';
}

/** Ask SpendWise's assistant mark: a small glass orb with a face. */
function AiOrb() {
  return (
    <span aria-hidden="true" className="sw-rail-orb">
      <i />
    </span>
  );
}

interface SidebarProps {
  company: Membership;
  /** Called after a link is used, so the mobile drawer can close. */
  onNavigate?: () => void;
  /** Desktop only: folded to an icon rail. */
  collapsed?: boolean;
  /** Desktop only: fold or unfold. Without it there is no fold button (mobile drawer). */
  onToggleCollapsed?: () => void;
}

/** Left sidebar: company card, the 15 pages with count badges, then Settings, Help, Sign out. */
export function Sidebar({
  company,
  onNavigate,
  collapsed = false,
  onToggleCollapsed,
}: SidebarProps) {
  const { data: counts } = useNavCounts();
  const signOut = useSignOut();
  const helpState = useHelpLinkState();
  const floating = onToggleCollapsed !== undefined;

  return (
    <div
      id="sw-sidebar-panel"
      className={cn('sw-rail', floating && 'sw-rail-floating')}
      data-collapsed={collapsed ? 'true' : 'false'}
    >
      {onToggleCollapsed && (
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="sw-rail-toggle"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="sw-sidebar-panel"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      )}

      <div className="sw-scroll sw-rail-scroll">
        <div className="sw-rail-brand">
          <CompanySwitcher current={company} variant="card" />
        </div>

        <nav aria-label="Main" className="flex-1">
          <ul className="grid grid-cols-1">
            {NAV_ITEMS.map((item) => {
              const { page, label, icon: Icon } = item;
              const badge = badgeFor(item, counts);
              const tone = badgeTone(item);
              const section = SECTION_STARTS[page];
              return (
                <li key={page}>
                  {section && (
                    <p aria-hidden="true" className="sw-rail-section">
                      {section}
                    </p>
                  )}
                  <NavLink
                    to={paths.companyPage(company.slug, page)}
                    onClick={onNavigate}
                    // Ask SpendWise: show its keyboard shortcut on hover (see useAskShortcut)
                    title={
                      page === 'ask' ? 'Ask SpendWise (Alt + Space)' : collapsed ? label : undefined
                    }
                    aria-keyshortcuts={page === 'ask' ? 'Alt+Space' : undefined}
                    className={cn(rowClass, page === 'ask' && 'sw-rail-ai')}
                  >
                    {page === 'ask' ? (
                      <AiOrb />
                    ) : (
                      <Icon className="sw-rail-icon" aria-hidden="true" />
                    )}
                    <span className="sw-rail-label">{label}</span>
                    {badge !== undefined && (
                      <span className="sw-badge" data-tone={tone}>
                        {badge}
                      </span>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sw-rail-footer">
          <NavLink
            to={paths.companyPage(company.slug, 'settings')}
            onClick={onNavigate}
            title={collapsed ? 'Settings' : undefined}
            className={rowClass}
          >
            <Settings className="sw-rail-icon" aria-hidden="true" />
            <span className="sw-rail-label">Settings</span>
          </NavLink>
          <NavLink
            to={paths.help}
            state={helpState}
            onClick={onNavigate}
            title={collapsed ? 'Help & support' : undefined}
            className={rowClass}
          >
            <HelpCircle className="sw-rail-icon" aria-hidden="true" />
            <span className="sw-rail-label">Help & support</span>
          </NavLink>
          <button
            type="button"
            onClick={() => void signOut()}
            title={collapsed ? 'Sign out' : undefined}
            className={cn(rowClass, 'w-full text-left')}
          >
            <LogOut className="sw-rail-icon" aria-hidden="true" />
            <span className="sw-rail-label">Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
