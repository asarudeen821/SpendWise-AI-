import { useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import type { SignedInDevice } from '@/api/profile';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  profileErrorText,
  useSessions,
  useSignOutDevice,
  useSignOutOtherDevices,
} from '@/hooks/useProfile';
import { useSignOut } from '@/hooks/useSignOut';
import { formatDate } from '@/lib/formatDate';
import { formatRelative } from '@/lib/formatRelative';
import { ConfirmDialog } from './ConfirmDialog';
import { ProfileSection } from './ProfileSection';

const isPhone = (d: SignedInDevice) => d.os === 'iOS' || d.os === 'Android';
const place = (d: SignedInDevice) => d.city ?? 'Unknown place';
const lastActive = (d: SignedInDevice) => {
  if (d.current) return 'Active now';
  const days = (Date.now() - new Date(d.lastSeen).getTime()) / 86_400_000;
  return days >= 7 ? formatDate(d.lastSeen) : formatRelative(d.lastSeen);
};

/** "2 hours ago", with the exact date ("7 Dec 2026") on hover and for screen readers. */
function LastActive({ d }: { d: SignedInDevice }) {
  return (
    <time dateTime={d.lastSeen} title={formatDate(d.lastSeen)}>
      {lastActive(d)}
    </time>
  );
}

function DeviceName({ d }: { d: SignedInDevice }) {
  const Icon = isPhone(d) ? Smartphone : Monitor;
  return (
    <div className="flex items-center gap-3">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">
          {d.os ?? d.device}
          {d.current && (
            <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
              This device
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

/** Where you're signed in: every device, sign out one, or all the others. */
export function SessionsSection() {
  const {
    data,
    isPending,
    isError,
    error,
    refetch,
    isFetching,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useSessions();
  const signOutOne = useSignOutDevice();
  const signOutOthers = useSignOutOtherDevices();
  const [confirmAll, setConfirmAll] = useState(false);
  const signOutHere = useSignOut();
  const [signingOutHere, setSigningOutHere] = useState(false);

  const others = (data ?? []).filter((d) => !d.current);

  const endOne = (d: SignedInDevice) =>
    signOutOne.mutate(d, {
      onSuccess: () => toast.success(`Signed out of ${d.device}`),
      onError: (err) => {
        // Already gone (signed out elsewhere, or expired): the list refreshes by itself
        if (err instanceof ApiError && err.status === 404)
          toast.info(`${d.device} was already signed out`);
        else toast.error(profileErrorText(err, "We couldn't sign that device out. Try again."));
      },
    });

  const endOthers = () =>
    signOutOthers.mutate(undefined, {
      onSuccess: ({ revoked }) => {
        setConfirmAll(false);
        toast.success(
          revoked > 0
            ? `Signed out of ${revoked} other ${revoked === 1 ? 'device' : 'devices'}`
            : 'No other devices were signed in',
        );
      },
      onError: (err) => {
        setConfirmAll(false);
        toast.error(profileErrorText(err, "We couldn't sign the other devices out. Try again."));
      },
    });

  // This device is signed out the normal way (the API won't end the session in use: USE_SIGN_OUT)
  const signOutButton = (d: SignedInDevice) =>
    d.current ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setSigningOutHere(true);
          void signOutHere();
        }}
        disabled={signingOutHere}
        aria-label="Sign out of this device"
      >
        {signingOutHere ? 'Signing out…' : 'Sign out'}
      </Button>
    ) : (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => endOne(d)}
        disabled={signOutOne.isPending && signOutOne.variables?.id === d.id}
        aria-label={`Sign out ${d.device}${d.city ? ` in ${d.city}` : ''}`}
      >
        {signOutOne.isPending && signOutOne.variables?.id === d.id ? 'Signing out…' : 'Sign out'}
      </Button>
    );

  return (
    <ProfileSection
      title="Where you're signed in"
      description="If you don't recognise a device, sign it out and change your password."
      actions={
        others.length > 0 && (
          <Button
            type="button"
            variant="danger-outline"
            size="sm"
            onClick={() => setConfirmAll(true)}
          >
            Sign out of all other devices
          </Button>
        )
      }
    >
      {isPending ? (
        <div className="grid gap-3" aria-busy="true" aria-label="Loading devices">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-14 w-full" />
          ))}
        </div>
      ) : isError ? (
        <InlineError
          message={profileErrorText(error, "We couldn't load your devices.")}
          onRetry={() => void refetch()}
        />
      ) : (
        <div aria-busy={isFetching}>
          {/* 768px and up: a table */}
          <table className="hidden w-full text-left text-sm md:table">
            <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Device
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Browser
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Place
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Last active
                </th>
                <th scope="col" className="py-2 font-semibold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 pr-4">
                    <DeviceName d={d} />
                  </td>
                  <td className="py-3 pr-4 text-muted-foreground">{d.browser ?? 'Unknown'}</td>
                  <td className="py-3 pr-4 text-muted-foreground">
                    {place(d)}
                    {d.ip && <span className="block text-xs">{d.ip}</span>}
                  </td>
                  <td className="py-3 pr-4 text-muted-foreground">
                    <LastActive d={d} />
                  </td>
                  <td className="py-3 text-right">{signOutButton(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Under 768px: cards */}
          <ul className="grid gap-3 md:hidden">
            {data.map((d) => (
              <li key={d.id} className="grid gap-2 rounded-control border border-border p-3">
                <DeviceName d={d} />
                <p className="text-sm text-muted-foreground">
                  {[d.browser, place(d)].filter(Boolean).join(' · ')} · <LastActive d={d} />
                </p>
                <div>{signOutButton(d)}</div>
              </li>
            ))}
          </ul>

          {hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? 'Loading…' : 'Show more devices'}
              </Button>
            </div>
          )}

          {others.length === 0 && !hasNextPage && (
            <p className="mt-4 text-sm text-muted-foreground">
              You're signed in on this device only. Nothing else to sign out.
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Sign out of all other devices?"
        description={
          hasNextPage
            ? 'This signs you out on every other device, including ones not shown yet. You stay signed in here.'
            : `This signs you out on ${others.length} other ${others.length === 1 ? 'device' : 'devices'}. You stay signed in here.`
        }
        confirmLabel="Sign out of all other devices"
        busyLabel="Signing out…"
        busy={signOutOthers.isPending}
        danger
        onConfirm={endOthers}
      />
    </ProfileSection>
  );
}
