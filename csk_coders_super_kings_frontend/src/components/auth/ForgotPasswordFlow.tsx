import { useEffect, useRef, useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSaveNewPassword, useSendResetLink } from '@/hooks/useForgotPassword';
import { paths } from '@/lib/paths';
import {
  forgotSchema,
  resetSchema,
  type ForgotValues,
  type ResetValues,
} from '@/lib/validation/resetPassword';
import { FormError } from './FormError';
import { PasswordInput } from './PasswordInput';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';
import { StepBar } from './StepBar';

const RESEND_SECONDS = 60;
const EXPIRED_MESSAGE = 'That link has expired. Send a new one.';
export const RATE_LIMIT_MESSAGE = 'Too many requests for this email. Try again in an hour.';
const NETWORK_MESSAGE = "We couldn't reach SpendWise. Check your connection and try again.";

const heading = 'mt-6 font-heading text-[26px] font-semibold leading-tight';
const linkClass =
  'rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const backLinkClass =
  'rounded-sm text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

type Stage = 'request' | 'sent' | 'reset' | 'done';
const STEP_OF: Record<Stage, number> = { request: 1, sent: 2, reset: 2, done: 3 };

/** The four states of /forgot-password. A ?token= in the URL opens "Set a new password". */
export function ForgotPasswordFlow() {
  const [searchParams, setSearchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const stage: Stage = done ? 'done' : token ? 'reset' : sentTo ? 'sent' : 'request';

  // A bad or old link goes back to state 1 with a message; the dead token leaves the URL
  const linkExpired = () => {
    setNotice(EXPIRED_MESSAGE);
    setSentTo(null);
    setSearchParams({}, { replace: true });
  };

  return (
    <>
      <StepBar step={STEP_OF[stage]} total={3} />
      {stage === 'request' && (
        <RequestStep
          notice={notice}
          onSent={(email) => {
            setNotice(null);
            setSentTo(email);
          }}
        />
      )}
      {stage === 'sent' && sentTo && (
        <SentStep email={sentTo} onChangeEmail={() => setSentTo(null)} />
      )}
      {stage === 'reset' && token && (
        <NewPasswordStep token={token} onExpired={linkExpired} onSaved={() => setDone(true)} />
      )}
      {stage === 'done' && <DoneStep />}
    </>
  );
}

function BackToSignIn() {
  return (
    <p className="mt-6 text-center">
      <Link to={paths.login} className={backLinkClass}>
        Back to sign in
      </Link>
    </p>
  );
}

/** Inline error with a "Try again" that repeats the last action; too many requests has no retry (it needs an hour). */
function NetworkError({
  show,
  limited = false,
  onRetry,
}: {
  show: boolean;
  limited?: boolean;
  onRetry: () => void;
}): ReactNode {
  if (limited) return <FormError>{RATE_LIMIT_MESSAGE}</FormError>;
  return (
    <FormError>
      {show ? (
        <>
          {NETWORK_MESSAGE}{' '}
          <button type="button" className="underline underline-offset-2" onClick={onRetry}>
            Try again
          </button>
        </>
      ) : null}
    </FormError>
  );
}

function RequestStep({
  notice,
  onSent,
}: {
  notice: string | null;
  onSent: (email: string) => void;
}) {
  const { send, isPending } = useSendResetLink();
  const [failed, setFailed] = useState(false);
  const [limited, setLimited] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const submit = handleSubmit(async ({ email }) => {
    setFailed(false);
    setLimited(false);
    const outcome = await send(email);
    if (outcome === 'sent') onSent(email);
    else if (outcome === 'limited') setLimited(true);
    else setFailed(true);
  });

  return (
    <>
      <h1 className={heading}>Forgot your password?</h1>
      <p className="mt-2 text-muted-foreground">
        No problem. Enter your work email and we'll send you a link to set a new one.
      </p>

      {notice && <FormError className="mt-4">{notice}</FormError>}

      <form onSubmit={submit} noValidate aria-busy={isPending} className="mt-5 grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="name@company.com"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'email-error' : undefined}
            {...register('email', {
              onChange: () => {
                setFailed(false);
                setLimited(false);
              },
            })}
          />
          {errors.email && (
            <p id="email-error" className="text-xs font-medium text-danger">
              {errors.email.message}
            </p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Sending…
            </>
          ) : (
            'Send reset link'
          )}
        </Button>

        <NetworkError show={failed} limited={limited} onRetry={() => void submit()} />
      </form>

      <p className="mt-5 text-xs text-muted-foreground">
        Signed in with Google or Microsoft? Reset your password there instead; SpendWise doesn't
        store it.
      </p>

      <BackToSignIn />
    </>
  );
}

function SentStep({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const { send, isPending } = useSendResetLink();
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const [failed, setFailed] = useState(false);
  const [limited, setLimited] = useState(false);

  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const id = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [secondsLeft]);

  const resend = async () => {
    setFailed(false);
    setLimited(false);
    const outcome = await send(email);
    if (outcome === 'sent') {
      setSecondsLeft(RESEND_SECONDS);
      toast.success(`We sent a new link to ${email}`);
    } else if (outcome === 'limited') {
      setLimited(true);
    } else {
      setFailed(true);
    }
  };

  const waiting = secondsLeft > 0;
  const label = isPending
    ? 'Sending…'
    : waiting
      ? `Send it again in 0:${String(secondsLeft).padStart(2, '0')}`
      : 'Send it again';

  return (
    <>
      <h1 className={heading}>Check your email</h1>
      <p className="mt-2 text-muted-foreground">
        We sent a reset link to{' '}
        <strong className="break-all font-semibold text-foreground">{email}</strong>. The link works
        for 30 minutes.
      </p>

      <div className="mt-5 grid gap-3">
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={waiting || isPending}
          onClick={() => void resend()}
        >
          {label}
        </Button>
        <NetworkError show={failed} limited={limited} onRetry={() => void resend()} />
        <p className="text-xs text-muted-foreground">
          Wrong address?{' '}
          <button type="button" className={linkClass} onClick={onChangeEmail}>
            Use a different email
          </button>
        </p>
      </div>

      <BackToSignIn />
    </>
  );
}

function NewPasswordStep({
  token,
  onExpired,
  onSaved,
}: {
  token: string;
  onExpired: () => void;
  onSaved: () => void;
}) {
  const { save, isPending } = useSaveNewPassword(token);
  const [failed, setFailed] = useState(false);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirm: '' },
  });
  const password = watch('password');
  const passwordField = register('password', { onChange: () => setFailed(false) });

  useEffect(() => {
    passwordRef.current?.focus();
  }, []);

  const submit = handleSubmit(async (values) => {
    setFailed(false);
    const failure = await save(values.password);
    if (failure === 'expired') onExpired();
    else if (failure === 'network') setFailed(true);
    else onSaved();
  });

  return (
    <>
      <h1 className={heading}>Set a new password</h1>
      <p className="mt-2 text-muted-foreground">
        Use at least 10 characters. Something you don't use anywhere else is best.
      </p>

      <form onSubmit={submit} noValidate aria-busy={isPending} className="mt-5 grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="new-password">New password</Label>
          <PasswordInput
            reveal="icon"
            id="new-password"
            autoComplete="new-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'new-password-error strength' : 'strength'}
            {...passwordField}
            ref={(el) => {
              passwordField.ref(el);
              passwordRef.current = el;
            }}
          />
          <PasswordStrengthMeter id="strength" password={password} />
          {errors.password && (
            <p id="new-password-error" className="text-xs font-medium text-danger">
              {errors.password.message}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="confirm-password">Confirm password</Label>
          <PasswordInput
            reveal="icon"
            id="confirm-password"
            autoComplete="new-password"
            aria-invalid={errors.confirm ? true : undefined}
            aria-describedby={errors.confirm ? 'confirm-error' : undefined}
            {...register('confirm')}
          />
          {errors.confirm && (
            <p id="confirm-error" className="text-xs font-medium text-danger">
              {errors.confirm.message}
            </p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Saving…
            </>
          ) : (
            'Save new password'
          )}
        </Button>

        <NetworkError show={failed} onRetry={() => void submit()} />
      </form>
    </>
  );
}

function DoneStep() {
  return (
    <>
      <h1 className={heading}>Password changed</h1>
      <p className="mt-2 text-muted-foreground">You've been signed out on other devices.</p>
      <Button asChild className="mt-6 w-full">
        <Link to={paths.login}>Sign in</Link>
      </Button>
    </>
  );
}
