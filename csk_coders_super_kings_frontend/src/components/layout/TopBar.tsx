import { Menu } from 'lucide-react';
import { useState } from 'react';
import type { Membership } from '@/api/auth';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CompanySwitcher } from './CompanySwitcher';
import { NotificationsBell } from './NotificationsBell';
import { SearchPalette } from './SearchPalette';
import { Sidebar } from './Sidebar';
import { UserMenu } from './UserMenu';

interface TopBarProps {
  company: Membership;
  /** Ctrl K opens the search. Off on pages that use Ctrl K for their own search box. */
  searchShortcut?: boolean;
}

/** Top bar: menu (small screens), company switcher, search, bell, avatar. */
export function TopBar({ company, searchShortcut = true }: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 sw-glassbar border-b border-border px-3 sm:gap-3 sm:px-6">
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setMenuOpen(true)}
        className="grid size-10 place-items-center rounded-control hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      <CompanySwitcher current={company} variant="compact" />

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <SearchPalette slug={company.slug} shortcut={searchShortcut} />
        <NotificationsBell slug={company.slug} />
        <UserMenu />
      </div>

      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent placement="left">
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <DialogDescription className="sr-only">Pages in {company.name}</DialogDescription>
          <Sidebar company={company} onNavigate={() => setMenuOpen(false)} />
        </DialogContent>
      </Dialog>
    </header>
  );
}
