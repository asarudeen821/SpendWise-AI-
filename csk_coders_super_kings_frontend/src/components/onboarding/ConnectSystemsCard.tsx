import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, PlugZap } from 'lucide-react';
import { toast } from 'sonner';
import { connectIntegration, type Integration } from '@/api/integrations';
import { onboardingKeys } from '@/api/onboarding';
import { Button } from '@/components/ui/button';
import { integrationKeys, useIntegrations } from '@/hooks/useIntegrations';
import { errorMessage } from '@/lib/errorMessage';

/** The three systems the wizard offers, matched without separators (google_workspace and google-workspace both match). */
const OFFERED = ['keka', 'googleworkspace', 'microsoft365'];
const plain = (key: string) => key.replace(/[-_]/g, '').toLowerCase();

interface ConnectSystemsCardProps {
  companyId: string;
  /** The server already counts a connected system as the company's data. */
  connectedSource: boolean;
  disabled?: boolean;
  onConnected: () => void;
}

/**
 * Step 2's third way in: connect an HR or identity system. Google and Microsoft go through their
 * sign-in page and come back to /onboarding?connected=<key>; the others connect straight away.
 */
export function ConnectSystemsCard({
  companyId,
  connectedSource,
  disabled,
  onConnected,
}: ConnectSystemsCardProps) {
  const qc = useQueryClient();
  const list = useIntegrations();
  const systems = OFFERED.map((k) => list.data?.items.find((i) => plain(i.key) === k)).filter(
    (i): i is Integration => i !== undefined,
  );
  const connected = systems.filter((s) => s.status === 'connected');
  // A system connected elsewhere (the Integrations screen) also counts as the company's data
  const ticks =
    connected.length > 0 ? connected.map((s) => s.name) : connectedSource ? ['a system'] : [];

  const connect = useMutation({
    mutationFn: (item: Integration) => connectIntegration(item.key, { returnTo: 'onboarding' }),
    onSuccess: async (result, item) => {
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: integrationKeys.list(companyId) }),
        qc.invalidateQueries({ queryKey: onboardingKeys.progress(companyId) }),
      ]);
      toast.success(`${item.name} is connected`);
      onConnected();
    },
    onError: (e, item) =>
      toast.error(errorMessage(e, `We could not connect ${item.name}. Try again.`)),
  });

  return (
    <section
      aria-labelledby="connect-systems-title"
      className="rounded-3xl border border-border bg-card p-5"
    >
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10">
          <PlugZap className="size-5 text-primary" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="connect-systems-title" className="text-base font-semibold">
            Connect systems
          </h3>
          <p className="text-sm text-muted-foreground">
            Link your HR or sign-in system and SpendWise keeps people and seats up to date by
            itself.
          </p>
        </div>
      </div>

      {ticks.length > 0 ? (
        <ul className="mt-4 grid gap-2" aria-label="Connected systems">
          {ticks.map((name) => (
            <li key={name} className="flex items-center gap-2 text-sm font-medium text-success">
              <Check className="size-4" aria-hidden="true" />
              Connected: {name}
            </li>
          ))}
        </ul>
      ) : null}

      {list.isError ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          We couldn&apos;t load the systems.{' '}
          <button type="button" className="underline" onClick={() => void list.refetch()}>
            Try again
          </button>
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {list.isPending ? (
            <span className="text-sm text-muted-foreground">Loading systems…</span>
          ) : (
            systems
              .filter((s) => s.status !== 'connected')
              .map((s) => (
                <Button
                  key={s.key}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled || connect.isPending}
                  aria-label={`Connect ${s.name}`}
                  onClick={() => connect.mutate(s)}
                >
                  {connect.isPending && connect.variables?.key === s.key
                    ? 'Connecting…'
                    : `Connect ${s.name}`}
                </Button>
              ))
          )}
        </div>
      )}
    </section>
  );
}
