import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@/api/api';
import { PROFILE_ERROR } from '@/api/profile';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { profileErrorText } from '@/hooks/useProfile';

interface PasswordCheckDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  danger?: boolean;
  /** Sends the password; rejects with the API error. */
  onSubmit: (password: string) => Promise<void>;
  /** Shown instead of the form once done, e.g. new backup codes. */
  result?: ReactNode;
}

/** Asks for the password before a sensitive change (turn off two-step sign-in, new backup codes). */
export function PasswordCheckDialog(props: PasswordCheckDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={props.open} onOpenChange={(next) => !busy && props.onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle className="font-heading text-xl font-semibold">{props.title}</DialogTitle>
        {props.result ? (
          <>
            <div className="mt-4">{props.result}</div>
            <div className="mt-6 flex justify-end">
              <DialogClose asChild>
                <Button type="button">I've saved these codes</Button>
              </DialogClose>
            </div>
          </>
        ) : (
          // Mounted per opening: the password field always starts empty
          <PasswordCheckForm {...props} busy={busy} setBusy={setBusy} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PasswordCheckForm({
  description,
  confirmLabel,
  busyLabel,
  danger = false,
  onSubmit,
  busy,
  setBusy,
}: PasswordCheckDialogProps & { busy: boolean; setBusy: (busy: boolean) => void }) {
  const id = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setError('Enter your password');
    setBusy(true);
    setError(null);
    try {
      await onSubmit(password);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === PROFILE_ERROR.WRONG_PASSWORD
          ? "That password isn't right"
          : profileErrorText(err),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogDescription className="mt-2 text-sm text-muted-foreground">
        {description}
      </DialogDescription>
      <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-4" noValidate>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-password`}>Your password</Label>
          <PasswordInput
            reveal="icon"
            id={`${id}-password`}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            autoFocus
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" variant={danger ? 'danger' : 'default'} disabled={busy}>
            {busy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </form>
    </>
  );
}
