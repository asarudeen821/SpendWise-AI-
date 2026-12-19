import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link, useMatch } from 'react-router-dom';
import type { Avatar } from '@/api/profile';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { suggestedInitials } from '@/lib/avatar';
import { useHelpLinkState } from '@/hooks/useHelpLinkState';
import { useSession } from '@/hooks/useSession';
import { useSignOut, useSignOutEverywhere } from '@/hooks/useSignOut';
import { paths } from '@/lib/paths';
import { ROLE_LABEL } from '@/lib/roles';
import { cn } from '@/lib/utils';

const SIZES = { sm: 'size-10 text-sm', md: 'size-12 text-base' } as const;

/**
 * The person's photo, or the colour they chose for their initials; otherwise their initials
 * on brand navy, as on the account menu board.
 */
function MenuAvatar({
  name,
  avatar,
  size,
}: {
  name: string;
  avatar?: Avatar;
  size: keyof typeof SIZES;
}) {
  if (avatar?.kind === 'PHOTO' || (avatar?.kind === 'INITIALS' && avatar.colour)) {
    return <UserAvatar name={name} avatar={avatar} className={SIZES[size]} />;
  }
  const initials = avatar?.kind === 'INITIALS' ? avatar.initials : suggestedInitials(name);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 select-none place-items-center rounded-full bg-brand-navy font-semibold text-white',
        SIZES[size],
      )}
    >
      {initials}
    </span>
  );
}

const ITEM = 'min-h-11 rounded-lg px-4 py-2.5 text-[15px] text-foreground';

/**
 * Avatar menu: who you are and your role in this company, then your profile, switching company,
 * notification settings and help; then sign out, and sign out of every device (with a confirm).
 */
export function UserMenu() {
  const { user, memberships } = useSession();
  const signOut = useSignOut();
  const helpState = useHelpLinkState();
  const signOutEverywhere = useSignOutEverywhere();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // The company open now (none on Profile, Help and the company list)
  const slug = useMatch('/m/:merchantSlug/*')?.params.merchantSlug;
  const company = slug ? memberships.find((m) => m.slug === slug) : undefined;

  const confirm = async () => {
    setBusy(true);
    await signOutEverywhere();
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Account menu"
          className="grid size-10 place-items-center rounded-full text-sm font-semibold transition hover:opacity-90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {user ? <MenuAvatar name={user.name} avatar={user.avatar} size="sm" /> : '?'}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={10}
          className="w-[20rem] rounded-2xl p-2 shadow-xl"
        >
          {user && (
            <>
              <DropdownMenuLabel className="flex items-center gap-3.5 px-4 pb-3.5 pt-3">
                <MenuAvatar name={user.name} avatar={user.avatar} size="md" />
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold text-foreground">
                    {user.name}
                  </span>
                  <span className="block truncate text-sm font-normal text-muted-foreground">
                    {user.email}
                  </span>
                  {company && (
                    <span className="block truncate text-sm font-normal text-muted-foreground">
                      {ROLE_LABEL[company.role]} in {company.name}
                    </span>
                  )}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="mx-2 my-1.5" />
            </>
          )}
          <DropdownMenuItem asChild className={ITEM}>
            <Link to={paths.profile}>Your profile and password</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={ITEM}>
            <Link to={paths.companies}>Switch company</Link>
          </DropdownMenuItem>
          {company && (
            <DropdownMenuItem asChild className={ITEM}>
              <Link to={`${paths.settings(company.slug)}?tab=notifications`}>
                Notification settings
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild className={ITEM}>
            <Link to={paths.help} state={helpState}>
              Help and support
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator className="mx-2 my-1.5" />
          <DropdownMenuItem
            onSelect={() => void signOut()}
            className={cn(ITEM, 'gap-2.5 font-semibold')}
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => setConfirmOpen(true)}
            className={cn(ITEM, 'text-danger data-[highlighted]:bg-danger-soft')}
          >
            Sign out of all devices
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirmOpen} onOpenChange={(open) => !busy && setConfirmOpen(open)}>
        <DialogContent>
          <DialogTitle className="font-heading text-xl font-semibold">
            Sign out of all devices?
          </DialogTitle>
          <DialogDescription className="mt-2 text-muted-foreground">
            This signs you out of SpendWise on every phone, laptop and browser, including this one.
            You'll need your password and code to sign back in.
          </DialogDescription>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button onClick={() => void confirm()} disabled={busy}>
              {busy ? 'Signing out…' : 'Sign out of all devices'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
