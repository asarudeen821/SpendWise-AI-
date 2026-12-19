import { useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { toast } from 'sonner';
import type { Profile } from '@/api/profile';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useDisableTwoStep, useNewBackupCodes, useProfile } from '@/hooks/useProfile';
import { BackupCodes } from './BackupCodes';
import { PasswordCheckDialog } from './PasswordCheckDialog';
import { ProfileSection } from './ProfileSection';
import { TwoStepSetupDialog } from './TwoStepSetupDialog';

type Open = 'setup' | 'disable' | 'codes' | null;

/** Two-step sign-in: on/off, set up with a QR code, and new backup codes. */
export function TwoStepSection({ profile }: { profile: Profile }) {
  const [open, setOpen] = useState<Open>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const disable = useDisableTwoStep();
  const regenerate = useNewBackupCodes();
  const { refetch } = useProfile();
  const on = profile.twoFactorOn;
  // Turning it off and new codes need the password; a Google/Microsoft-only account has none yet
  const canManage = profile.hasPassword;

  const close = () => {
    setOpen(null);
    setCodes(null);
  };

  return (
    <ProfileSection
      title="Two-step sign-in"
      description="After your password, enter a code from an app on your phone. A stolen password alone can't get in."
    >
      <div className="flex flex-col gap-4 rounded-control border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {on ? (
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          ) : (
            <ShieldOff
              className="mt-0.5 size-5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <div>
            <p className="text-sm font-semibold text-foreground">{on ? 'On' : 'Off'}</p>
            <p id="two-step-status" className="text-sm text-muted-foreground">
              {on
                ? 'You enter a code from your authenticator app when you sign in.'
                : 'Only your password protects your account.'}
            </p>
            {on && !canManage && (
              <p className="mt-1 text-xs text-muted-foreground">
                Set a password above to turn this off or get new backup codes.
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {on && canManage && (
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen('codes')}>
              Get new codes
            </Button>
          )}
          {(!on || canManage) && (
            <Switch
              checked={on}
              aria-label="Two-step sign-in"
              aria-describedby="two-step-status"
              onCheckedChange={(next) => setOpen(next ? 'setup' : 'disable')}
            />
          )}
        </div>
      </div>

      <TwoStepSetupDialog
        open={open === 'setup'}
        onOpenChange={(next) => !next && close()}
        onAlreadyOn={() => {
          close();
          void refetch();
          toast.info('Two-step sign-in is already on');
        }}
      />

      <PasswordCheckDialog
        open={open === 'disable'}
        onOpenChange={(next) => !next && close()}
        title="Turn off two-step sign-in?"
        description="Your backup codes stop working, and anyone with your password could sign in."
        confirmLabel="Turn off"
        busyLabel="Turning off…"
        danger
        onSubmit={async (password) => {
          await disable.mutateAsync({ password });
          close();
          toast.success('Two-step sign-in is off');
        }}
      />

      <PasswordCheckDialog
        open={open === 'codes'}
        onOpenChange={(next) => !next && close()}
        title="Get new backup codes"
        description="Your old backup codes stop working as soon as new ones are made."
        confirmLabel="Get new codes"
        busyLabel="Making codes…"
        onSubmit={async (password) => {
          const r = await regenerate.mutateAsync({ password });
          setCodes(r.backupCodes);
          toast.success('New backup codes ready. Your old codes no longer work.');
        }}
        result={codes ? <BackupCodes codes={codes} /> : undefined}
      />
    </ProfileSection>
  );
}
