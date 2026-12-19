import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { Logo } from '@/components/common/Logo';
import { TooltipProvider } from '@/components/ui/tooltip';
import { paths } from '@/lib/paths';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useAskShortcut } from './useAskShortcut';
import { UserMenu } from './UserMenu';

/** The sidebar remembers being folded to an icon rail (this browser only; looks only). */
const COLLAPSED_KEY = 'sw-sidebar-collapsed';
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}
function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, value ? '1' : '0');
  } catch {
    // Storage blocked (private mode): the fold still works for this visit
  }
}

interface AppFrameProps {
  /** The company whose sidebar and top bar are shown. */
  company: Membership;
  /** Let the top bar search open on Ctrl K. Off where the page has its own search on Ctrl K. */
  searchShortcut?: boolean;
  children: ReactNode;
}

/**
 * The signed-in shell: left sidebar plus the top bar (company switcher, search, notifications,
 * account menu) around the page. Used by every company page and by Help & support.
 */
export function AppFrame({ company, searchShortcut = true, children }: AppFrameProps) {
  // Alt + Space: open Ask SpendWise from anywhere in this company
  useAskShortcut(company.slug);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      writeCollapsed(!c);
      return !c;
    });

  return (
    <TooltipProvider delayDuration={150}>
      <div className="sw-frame min-h-screen lg:grid" data-collapsed={collapsed ? 'true' : 'false'}>
        <aside
          aria-label="Sidebar"
          // z-40: above the sticky top bar (z-30) so the fold button on the edge is never clipped
          className="sw-sidebar sticky top-0 z-40 hidden h-screen p-3 lg:block"
        >
          <Sidebar company={company} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
        </aside>
        <div className="min-w-0">
          <TopBar company={company} searchShortcut={searchShortcut} />
          {children}
        </div>
      </div>
    </TooltipProvider>
  );
}

/**
 * The same top bar for someone signed in with no company yet (e.g. on Help & support):
 * the logo, a way to pick or add a company, and the account menu.
 */
export function NoCompanyFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-card px-3 sm:px-6">
        <Link
          to={paths.companies}
          className="rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <Link
            to={paths.companies}
            className="rounded-control px-3 py-2 text-sm font-medium text-primary hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Choose a company
          </Link>
          <UserMenu />
        </div>
      </header>
      {children}
    </div>
  );
}
