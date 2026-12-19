import { useEffect, useRef, type FormEvent } from 'react';
import { useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { loginWithEmailPath } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { isPersonalEmail, type SignUpForm } from '@/lib/validation/signUp';
import { BlurInText } from './SignInMotion';
import { SsoButtons } from './SsoButtons';
import { StepProgress } from './StepProgress';

export type StepFocus = 'heading' | 'email' | null;

interface SignUpAccountStepProps {
  form: SignUpForm;
  onContinue: (event: FormEvent<HTMLFormElement>) => void;
  /** The server said this email already has an account. */
  emailTaken: boolean;
  onEmailEdited: () => void;
  /** Where focus goes when this step opens (null on first page load). */
  focusOnOpen: StepFocus;
}

/** Step 1, from the design board: SSO, or full name + work email. */
export function SignUpAccountStep({
  form,
  onContinue,
  emailTaken,
  onEmailEdited,
  focusOnOpen,
}: SignUpAccountStepProps) {
  const {
    register,
    control,
    trigger,
    getFieldState,
    setFocus,
    formState: { errors },
  } = form;
  const heading = useRef<HTMLHeadingElement>(null);
  const email = useWatch({ control, name: 'email' });
  const personal = isPersonalEmail(email);

  useEffect(() => {
    if (focusOnOpen === 'email') setFocus('email');
    else if (focusOnOpen === 'heading') heading.current?.focus();
  }, [focusOnOpen, setFocus]);

  // After a failed Continue, re-check a field as it is corrected
  const recheck = (name: 'fullName' | 'email') => () => {
    if (getFieldState(name).invalid) void trigger(name);
  };

  const emailError = errors.email?.message;
  const emailInvalid = Boolean(emailError) || emailTaken;

  return (
    <>
      <StepProgress step={1} total={2} />
      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-4 font-heading text-[26px] font-semibold leading-tight focus:outline-none"
      >
        <BlurInText text="Create your account" />
      </h1>

      <div className="mt-5">
        <SsoButtons intent="signup" iconOnly />
      </div>

      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        <span>or use your work email</span>
        <Separator className="flex-1" />
      </div>

      <form onSubmit={onContinue} noValidate className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="fullName">Your full name</Label>
          <Input
            id="fullName"
            autoComplete="name"
            placeholder="Retcha Arora"
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={errors.fullName ? 'fullName-error' : undefined}
            {...register('fullName', { onChange: recheck('fullName') })}
          />
          {errors.fullName && (
            <p id="fullName-error" className="text-xs font-medium text-danger">
              {errors.fullName.message}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="name@company.com"
            aria-invalid={emailInvalid ? true : undefined}
            aria-describedby={emailInvalid ? 'email-error email-hint' : 'email-hint'}
            {...register('email', {
              onChange: () => {
                if (emailTaken) onEmailEdited();
                recheck('email')();
              },
            })}
          />
          {emailError ? (
            <p id="email-error" className="text-xs font-medium text-danger">
              {emailError}
            </p>
          ) : emailTaken ? (
            <p id="email-error" className="text-xs font-medium text-danger">
              You already have an account.{' '}
              <Link
                to={loginWithEmailPath(email.trim())}
                className="rounded-sm underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Sign in instead?
              </Link>
            </p>
          ) : null}
          <p
            id="email-hint"
            aria-live="polite"
            className={cn(
              'flex gap-1.5 text-xs',
              personal ? 'font-medium text-warning' : 'text-muted-foreground',
            )}
          >
            {personal && <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
            {personal
              ? 'Use your work email so teammates can find your company.'
              : 'Use your company email so teammates can find your company.'}
          </p>
        </div>

        <Button type="submit" className="mt-1 w-full">
          Continue
        </Button>
      </form>
    </>
  );
}
