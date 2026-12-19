import { useState, type ComponentType, type SVGProps } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import {
  PROFILE_ERROR,
  PROVIDER_NAME,
  SIGN_IN_PROVIDERS,
  type Profile,
  type SignInProvider,
} from '@/api/profile';
import { GoogleIcon, MicrosoftIcon } from '@/components/auth/BrandIcons';
import { Button } from '@/components/ui/button';
import { profileErrorText, useConnectProvider, useDisconnectProvider } from '@/hooks/useProfile';
import { formatDate } from '@/lib/formatDate';
import { ConfirmDialog } from './ConfirmDialog';
import { ProfileSection } from './ProfileSection';

const PROVIDER_ICON: Record<SignInProvider, ComponentType<SVGProps<SVGSVGElement>>> = {
  google: GoogleIcon,
  microsoft: MicrosoftIcon,
};

/** Google and Microsoft: connect (a trip to the provider and back) or disconnect. */
export function SignInMethodsSection({ profile }: { profile: Profile }) {
  const navigate = useNavigate();
  const connect = useConnectProvider();
  const disconnect = useDisconnectProvider();
  const [confirm, setConfirm] = useState<SignInProvider | null>(null);
  // Without a password, the only linked account is the only way in: it can't be removed
  const onlyWayIn = !profile.hasPassword && profile.providers.length === 1;

  const startConnect = (provider: SignInProvider) =>
    connect.mutate(provider, {
      // The provider's page (a full redirect), or an in-app path when nothing needs to leave the app
      onSuccess: ({ url }) =>
        url.startsWith('/') && !url.startsWith('//') ? navigate(url) : window.location.assign(url),
      onError: (err) => {
        if (err instanceof ApiError && err.code === PROFILE_ERROR.PROVIDER_NOT_CONFIGURED) {
          toast.error(`Signing in with ${PROVIDER_NAME[provider]} isn't available yet.`);
        } else {
          toast.error(
            profileErrorText(err, `We couldn't connect ${PROVIDER_NAME[provider]}. Try again.`),
          );
        }
      },
    });

  const doDisconnect = () => {
    if (!confirm) return;
    const provider = confirm;
    disconnect.mutate(provider, {
      onSuccess: () => {
        setConfirm(null);
        toast.success(`${PROVIDER_NAME[provider]} disconnected`);
      },
      onError: (err) => {
        setConfirm(null);
        toast.error(
          err instanceof ApiError && err.code === PROFILE_ERROR.LAST_SIGN_IN_METHOD
            ? 'This is the only way you can sign in. Set a password first.'
            : profileErrorText(
                err,
                `We couldn't disconnect ${PROVIDER_NAME[provider]}. Try again.`,
              ),
        );
      },
    });
  };

  return (
    <ProfileSection
      title="Other ways to sign in"
      description="Use your work Google or Microsoft account instead of a password."
    >
      <ul className="divide-y divide-border rounded-control border border-border">
        {SIGN_IN_PROVIDERS.map((provider) => {
          const linked = profile.providers.find((p) => p.provider === provider);
          const Icon = PROVIDER_ICON[provider];
          const name = PROVIDER_NAME[provider];
          const connecting = connect.isPending && connect.variables === provider;
          return (
            <li
              key={provider}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Icon className="size-6 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {linked
                      ? `Connected${linked.email ? ` as ${linked.email}` : ''} · since ${formatDate(linked.linkedAt)}`
                      : 'Not connected'}
                  </p>
                </div>
              </div>
              {linked ? (
                onlyWayIn ? (
                  <p className="text-xs text-muted-foreground sm:max-w-[220px] sm:text-right">
                    This is how you sign in. Set a password to disconnect it.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="danger-outline"
                    size="sm"
                    onClick={() => setConfirm(provider)}
                    aria-label={`Disconnect ${name}`}
                  >
                    Disconnect
                  </Button>
                )
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => startConnect(provider)}
                  disabled={connect.isPending}
                  aria-label={`Connect ${name}`}
                >
                  {connecting ? 'Opening…' : 'Connect'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Disconnect ${confirm ? PROVIDER_NAME[confirm] : ''}?`}
        description={`You won't be able to sign in with ${confirm ? PROVIDER_NAME[confirm] : 'it'} until you connect it again.`}
        confirmLabel="Disconnect"
        busyLabel="Disconnecting…"
        busy={disconnect.isPending}
        danger
        onConfirm={doDisconnect}
      />
    </ProfileSection>
  );
}
