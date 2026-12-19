import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { PROFILE_ERROR, type TwoStepSetup } from '@/api/profile';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { profileErrorText, useEnableTwoStep, useStartTwoStep } from '@/hooks/useProfile';
import { SIX_DIGITS } from '@/lib/validation/profile';
import { BackupCodes } from './BackupCodes';

interface TwoStepSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Two-step sign-in was turned on elsewhere meanwhile. */
  onAlreadyOn: () => void;
}

/** Scan the QR code, type a code from the app, then save the backup codes. */
export function TwoStepSetupDialog({ open, onOpenChange, onAlreadyOn }: TwoStepSetupDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] max-w-[480px] overflow-y-auto">
        {/* Mounted per opening: a new secret every time */}
        <TwoStepSetupFlow onAlreadyOn={onAlreadyOn} onBusyChange={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

function TwoStepSetupFlow({
  onAlreadyOn,
  onBusyChange,
}: {
  onAlreadyOn: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const id = useId();
  const start = useStartTwoStep();
  const enable = useEnableTwoStep();
  const [setup, setSetup] = useState<TwoStepSetup | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const { mutate: startMutate } = start;

  const begin = useCallback(() => {
    setSetup(null);
    startMutate(undefined, {
      onSuccess: setSetup,
      onError: (err) => {
        if (err instanceof ApiError && err.status === 409) onAlreadyOn();
      },
    });
  }, [startMutate, onAlreadyOn]);

  // Ask the server for a secret once when the dialog opens (StrictMode runs effects twice)
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    begin();
  }, [begin]);

  const busy = enable.isPending;
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!SIX_DIGITS.test(code)) return setCodeError('Enter the 6-digit code from your app');
    setCodeError(null);
    enable.mutate(
      { code },
      {
        onSuccess: ({ backupCodes: codes }) => {
          setBackupCodes(codes);
          toast.success('Two-step sign-in is on');
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === PROFILE_ERROR.INVALID_CODE) {
            setCodeError(
              "That code didn't work. Check the time on your phone and try the newest code.",
            );
          } else if (err instanceof ApiError && err.code === PROFILE_ERROR.SETUP_NOT_STARTED) {
            setCodeError('This setup expired. We made a new QR code; scan it again.');
            begin();
          } else if (err instanceof ApiError && err.status === 409) {
            onAlreadyOn();
          } else {
            setCodeError(profileErrorText(err));
          }
        },
      },
    );
  };

  const copySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      toast.success('Key copied');
    } catch {
      toast.error("We couldn't copy the key. Select it and copy by hand.");
    }
  };

  return (
    <>
      <DialogTitle className="font-heading text-xl font-semibold">
        {backupCodes ? 'Save your backup codes' : 'Set up two-step sign-in'}
      </DialogTitle>

      {backupCodes ? (
        <>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            If you lose your phone, sign in with one of these codes instead.
          </DialogDescription>
          <div className="mt-4">
            <BackupCodes codes={backupCodes} />
          </div>
          <div className="mt-6 flex justify-end">
            <DialogClose asChild>
              <Button type="button">I've saved these codes</Button>
            </DialogClose>
          </div>
        </>
      ) : (
        <>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            Scan this QR code with an authenticator app such as Google Authenticator or Microsoft
            Authenticator, then type the 6-digit code it shows.
          </DialogDescription>

          <div className="mt-4">
            {start.isError ? (
              <InlineError
                message={profileErrorText(start.error, "We couldn't start the setup.")}
                onRetry={begin}
              />
            ) : !setup ? (
              <div
                className="grid justify-items-center gap-3"
                aria-busy="true"
                aria-label="Loading QR code"
              >
                <Skeleton className="size-44" />
                <Skeleton className="h-4 w-56" />
              </div>
            ) : (
              <div className="grid justify-items-center gap-3">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrSvg)}`}
                  alt="QR code to add SpendWise to your authenticator app"
                  className="size-44 rounded-control border border-border bg-white p-2"
                />
                <div className="grid w-full gap-1 text-center">
                  <p className="text-xs text-muted-foreground">
                    Can't scan it? Type this key instead:
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <code className="break-all rounded bg-background px-2 py-1 font-mono text-sm text-foreground">
                      {setup.secret}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="Copy key"
                      onClick={() => void copySecret(setup.secret)}
                    >
                      <Copy aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={submit} noValidate className="mt-5 grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-code`}>6-digit code</Label>
              <Input
                id={`${id}-code`}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setCodeError(null);
                }}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={6}
                disabled={!setup}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? `${id}-error` : undefined}
                className="max-w-[200px] font-mono tracking-[0.3em]"
              />
              {codeError && (
                <p id={`${id}-error`} role="alert" className="text-xs text-danger">
                  {codeError}
                </p>
              )}
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={busy}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={busy || !setup}>
                {busy ? 'Checking…' : 'Turn on'}
              </Button>
            </div>
          </form>
        </>
      )}
    </>
  );
}
