import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useVerify2fa, type VerifyError } from '@/hooks/useVerify2fa';
import { loginPath } from '@/lib/paths';
import { clearPendingChallenge } from '@/lib/pendingChallenge';
import { cn } from '@/lib/utils';
import {
  OTP_LENGTH,
  verifyDefaults,
  verifySchema,
  type VerifyMode,
  type VerifyValues,
} from '@/lib/validation/verify';
import { FormError } from './FormError';
import { OtpInput, type OtpInputHandle } from './OtpInput';

const ERROR_TEXT: Record<VerifyError, string> = {
  invalidCode: "That code didn't work. Codes change every 30 seconds.",
  invalidBackup: "That backup code didn't work. Check it and try again.",
  locked: 'Too many tries. Please start again from sign in.',
  network: "We couldn't reach SpendWise. Check your connection and try again.",
};

const linkClass =
  'rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer';

interface VerifyFormProps {
  challengeId: string;
  /** Shown in "type the 6-digit code for …"; null when opened without coming from Sign in. */
  email: string | null;
  next: string | null;
}

export function VerifyForm({ challengeId, email, next }: VerifyFormProps) {
  const { verify, isPending, error, clearError } = useVerify2fa(challengeId, next);
  const otpRef = useRef<OtpInputHandle | null>(null);
  const submitting = useRef(false);
  const modeSwitched = useRef(false);
  const [codeRejected, setCodeRejected] = useState(false);
  const [shaking, setShaking] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setFocus,

    clearErrors,
    formState: { errors },
  } = useForm<VerifyValues>({
    resolver: zodResolver(verifySchema),
    defaultValues: verifyDefaults,
    // Check only on submit: "Enter all 6 digits" must not appear while someone is typing
    reValidateMode: 'onSubmit',
  });
  const mode = useWatch({ control, name: 'mode' });

  const onSubmit = async (values: VerifyValues) => {
    if (submitting.current) return; // auto-submit and a click can't both send
    submitting.current = true;
    const failure = await verify(values);
    submitting.current = false;

    if (values.mode === 'app' && (failure === 'invalidCode' || failure === 'locked')) {
      // Boxes shake, turn red, clear, and focus goes back to the first one
      setValue('code', '');
      setCodeRejected(true);
      setShaking(true);
      otpRef.current?.focus(0);
    } else if (values.mode === 'backup' && (failure === 'invalidBackup' || failure === 'locked')) {
      setValue('backupCode', '');
      setFocus('backupCode');
    }
  };
  const submit = (event?: FormEvent) => handleSubmit(onSubmit)(event);

  const switchMode = (nextMode: VerifyMode) => {
    modeSwitched.current = true;
    setValue('mode', nextMode);
    clearErrors();
    clearError();
    setCodeRejected(false);
  };

  // Move focus to the new field after switching between app code and backup code
  useEffect(() => {
    if (!modeSwitched.current) return;
    if (mode === 'app') otpRef.current?.focus(0);
    else setFocus('backupCode');
  }, [mode, setFocus]);

  return (
    <>
      <p className="mb-6 mt-2 text-muted-foreground">
        {mode === 'app' ? (
          <>
            Open your authenticator app and type the 6-digit code for{' '}
            {email ? (
              <strong className="font-semibold text-foreground">{email}</strong>
            ) : (
              'your account'
            )}
            . You can paste the whole code at once.
          </>
        ) : (
          'Type one of the backup codes you saved when you turned on two-step verification. Each code works once.'
        )}
      </p>

      <form onSubmit={submit} noValidate aria-busy={isPending} className="grid gap-4">
        {mode === 'app' ? (
          <div className="grid gap-2">
            <p id="otp-label" className="text-sm font-semibold">
              6-digit code
            </p>
            <div
              className={cn(shaking && 'animate-shake motion-reduce:animate-none')}
              onAnimationEnd={() => setShaking(false)}
            >
              <Controller
                control={control}
                name="code"
                render={({ field }) => (
                  <OtpInput
                    ref={(handle) => {
                      otpRef.current = handle;
                      field.ref(handle);
                    }}
                    length={OTP_LENGTH}
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);
                      clearErrors('code');
                      setCodeRejected(false);
                      clearError();
                    }}
                    onComplete={() => void submit()}
                    onBlur={field.onBlur}
                    invalid={codeRejected || Boolean(errors.code)}
                    readOnly={isPending}
                    labelledBy="otp-label"
                    describedBy={errors.code ? 'otp-error otp-hint' : 'otp-hint'}
                  />
                )}
              />
            </div>
            {errors.code && (
              <p id="otp-error" className="text-xs font-medium text-danger">
                {errors.code.message}
              </p>
            )}
            <p id="otp-hint" className="text-xs text-muted-foreground">
              The code changes every 30 seconds. We'll continue as soon as all 6 digits are in.
            </p>
          </div>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="backupCode">Backup code</Label>
            <Input
              id="backupCode"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={errors.backupCode ? true : undefined}
              aria-describedby={errors.backupCode ? 'backup-error' : undefined}
              {...register('backupCode', { onChange: clearError })}
            />
            {errors.backupCode && (
              <p id="backup-error" className="text-xs font-medium text-danger">
                {errors.backupCode.message}
              </p>
            )}
          </div>
        )}

        <FormError>{error ? ERROR_TEXT[error] : null}</FormError>

        <Controller
          control={control}
          name="trustDevice"
          render={({ field }) => (
            <div className="flex items-center gap-2.5">
              <Checkbox
                id="trustDevice"
                ref={field.ref}
                checked={field.value}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
              <Label
                htmlFor="trustDevice"
                className="cursor-pointer font-normal text-muted-foreground"
              >
                Don't ask again on this computer for 30 days
              </Label>
            </div>
          )}
        />

        <Button type="submit" className="mt-1 w-full" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Verifying…
            </>
          ) : (
            'Verify and continue'
          )}
        </Button>

        {/* Tells screen-reader users the auto-submit happened */}
        <p role="status" className="sr-only">
          {isPending ? 'Checking your code…' : ''}
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          {mode === 'app' ? (
            <button type="button" className={linkClass} onClick={() => switchMode('backup')}>
              Lost your phone? Use a backup code
            </button>
          ) : (
            <button type="button" className={linkClass} onClick={() => switchMode('app')}>
              Use the authenticator app instead
            </button>
          )}
          <Link to={loginPath(next)} className={linkClass} onClick={clearPendingChallenge}>
            Back to sign in
          </Link>
        </div>
      </form>
    </>
  );
}
