import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useVerifyEmail, type EmailCodeError } from '@/hooks/useVerifyEmail';
import { cn } from '@/lib/utils';
import { emailCodeSchema } from '@/lib/validation/signUp';
import { OTP_LENGTH } from '@/lib/validation/verify';
import { FormError } from './FormError';
import { OtpInput, type OtpInputHandle } from './OtpInput';
import { BlurInText } from './SignInMotion';

const ERROR_TEXT: Record<'invalid' | 'network', string> = {
  invalid: "That code didn't work. Check the latest email from us and try again.",
  network: "We couldn't reach SpendWise. Check your connection and try again.",
};

const linkClass =
  'rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer disabled:cursor-not-allowed disabled:opacity-60';

interface EmailCodeStepProps {
  signupId: string;
  email: string;
  resendAfterSec: number;
  /** Back to step 1 with the email field focused. */
  onUseDifferentEmail: () => void;
  /** The code can no longer be used: back to step 2 to create the account again. */
  onRestart: (reason: 'expired' | 'locked') => void;
}

/** "Check your email": the code boxes from the 2-step check, with auto-submit on the 6th digit. */
export function EmailCodeStep({
  signupId,
  email,
  resendAfterSec,
  onUseDifferentEmail,
  onRestart,
}: EmailCodeStepProps) {
  const { verify, resend, isVerifying, isResending } = useVerifyEmail(signupId);
  const otpRef = useRef<OtpInputHandle | null>(null);
  const submitting = useRef(false);
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<keyof typeof ERROR_TEXT | null>(null);
  const [rejected, setRejected] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(resendAfterSec);

  // Ready to type or paste straight away
  useEffect(() => {
    otpRef.current?.focus(0);
  }, []);

  // "Resend code" count-down, one second at a time
  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const id = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [secondsLeft]);

  const handleFailure = (failure: EmailCodeError) => {
    if (failure === 'expired' || failure === 'locked') {
      onRestart(failure);
      return;
    }
    setError(failure);
    if (failure === 'invalid') {
      // Same as the 2-step check: shake, turn red, clear, back to the first box
      setCode('');
      setRejected(true);
      setShaking(true);
      otpRef.current?.focus(0);
    }
  };

  const submit = async (value: string) => {
    const parsed = emailCodeSchema.safeParse(value);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Enter all 6 digits');
      otpRef.current?.focus();
      return;
    }
    if (submitting.current) return; // auto-submit and a click can't both send
    submitting.current = true;
    const failure = await verify(parsed.data);
    submitting.current = false;
    if (failure) handleFailure(failure);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit(code);
  };

  const onResend = async () => {
    setError(null);
    const result = await resend();
    if (typeof result === 'number') {
      setSecondsLeft(result);
      setCode('');
      setRejected(false);
      toast.success(`We sent a new code to ${email}`);
      otpRef.current?.focus(0);
    } else {
      handleFailure(result);
    }
  };

  return (
    <>
      <h1 className="font-heading text-[26px] font-semibold leading-tight">
        <BlurInText text="Check your email" />
      </h1>
      <p className="mb-6 mt-2 text-muted-foreground">
        We sent a 6-digit code to <strong className="font-semibold text-foreground">{email}</strong>
        . You can paste the whole code at once.
      </p>

      <form onSubmit={onSubmit} noValidate aria-busy={isVerifying} className="grid gap-4">
        <div className="grid gap-2">
          <p id="email-code-label" className="text-sm font-semibold">
            6-digit code
          </p>
          <div
            className={cn(shaking && 'animate-shake motion-reduce:animate-none')}
            onAnimationEnd={() => setShaking(false)}
          >
            <OtpInput
              ref={otpRef}
              length={OTP_LENGTH}
              value={code}
              onChange={(value) => {
                setCode(value);
                setFieldError(null);
                setRejected(false);
                setError(null);
              }}
              onComplete={(value) => void submit(value)}
              invalid={rejected || Boolean(fieldError)}
              readOnly={isVerifying}
              labelledBy="email-code-label"
              describedBy={fieldError ? 'email-code-error email-code-hint' : 'email-code-hint'}
            />
          </div>
          {fieldError && (
            <p id="email-code-error" className="text-xs font-medium text-danger">
              {fieldError}
            </p>
          )}
          <p id="email-code-hint" className="text-xs text-muted-foreground">
            The code works for 10 minutes. We'll continue as soon as all 6 digits are in.
          </p>
        </div>

        <FormError>{error ? ERROR_TEXT[error] : null}</FormError>

        <Button type="submit" className="mt-1 w-full" disabled={isVerifying}>
          {isVerifying ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Verifying…
            </>
          ) : (
            'Verify and continue'
          )}
        </Button>

        <p role="status" className="sr-only">
          {isVerifying ? 'Checking your code…' : ''}
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          {secondsLeft > 0 ? (
            <span className="text-muted-foreground">
              Resend code in 0:{String(secondsLeft).padStart(2, '0')}
            </span>
          ) : (
            <button
              type="button"
              className={linkClass}
              onClick={() => void onResend()}
              disabled={isResending}
            >
              {isResending ? 'Sending…' : 'Resend code'}
            </button>
          )}
          <button type="button" className={linkClass} onClick={onUseDifferentEmail}>
            Use a different email
          </button>
        </div>
      </form>
    </>
  );
}
