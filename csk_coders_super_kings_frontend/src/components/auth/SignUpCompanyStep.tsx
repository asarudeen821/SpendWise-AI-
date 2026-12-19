import { useEffect, useRef, type FormEvent } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { env } from '@/lib/env';
import { checkPassword } from '@/lib/passwordStrength';
import { paths } from '@/lib/paths';
import { slugify } from '@/lib/slug';
import type { SignUpForm } from '@/lib/validation/signUp';
import { FormError } from './FormError';
import { PasswordInput } from './PasswordInput';
import { PasswordStrength } from './PasswordStrength';
import { BlurInText } from './SignInMotion';
import { StepProgress } from './StepProgress';

const termsLinkClass =
  'rounded-sm text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface SignUpCompanyStepProps {
  form: SignUpForm;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  isPending: boolean;
  /** Inline message: a failed request, or why the user was sent back here. */
  message: { tone: 'danger' | 'warning'; text: string } | null;
  focusHeading: boolean;
}

/** Step 2, from the design board: company name (with its link), password, terms. */
export function SignUpCompanyStep({
  form,
  onSubmit,
  onBack,
  isPending,
  message,
  focusHeading,
}: SignUpCompanyStepProps) {
  const {
    register,
    control,
    formState: { errors },
  } = form;
  const heading = useRef<HTMLHeadingElement>(null);
  const [companyName, password, email] = useWatch({
    control,
    name: ['companyName', 'password', 'email'],
  });
  // The board shows "acme" until something is typed
  const slug = slugify(companyName) || 'acme';
  const strength = checkPassword(password, email);

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  const passwordDescribedBy = [errors.password && 'password-error', 'password-strength']
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <StepProgress step={2} total={2} />
      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-4 font-heading text-[26px] font-semibold leading-tight focus:outline-none"
      >
        <BlurInText text="Add your company" />
      </h1>

      <form onSubmit={onSubmit} noValidate aria-busy={isPending} className="mt-5 grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="companyName">Company name</Label>
          <Input
            id="companyName"
            autoComplete="organization"
            placeholder="Acme Corp"
            aria-invalid={errors.companyName ? true : undefined}
            aria-describedby={
              errors.companyName ? 'companyName-error companyName-hint' : 'companyName-hint'
            }
            {...register('companyName')}
          />
          {errors.companyName && (
            <p id="companyName-error" className="text-xs font-medium text-danger">
              {errors.companyName.message}
            </p>
          )}
          <p id="companyName-hint" className="text-xs text-muted-foreground">
            This becomes your company in SpendWise. Your link will be{' '}
            <span className="break-all">
              {env.appDomain}/m/{slug}
            </span>
          </p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="password">Create a password</Label>
          <PasswordInput
            id="password"
            reveal="icon"
            autoComplete="new-password"
            placeholder="At least 10 characters"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={passwordDescribedBy}
            {...register('password')}
          />
          {errors.password && (
            <p id="password-error" className="text-xs font-medium text-danger">
              {errors.password.message}
            </p>
          )}
          <PasswordStrength check={strength} id="password-strength" />
        </div>

        <Controller
          control={control}
          name="acceptTerms"
          render={({ field }) => (
            <div className="grid gap-2">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="acceptTerms"
                  ref={field.ref}
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  aria-invalid={errors.acceptTerms ? true : undefined}
                  aria-describedby={errors.acceptTerms ? 'acceptTerms-error' : undefined}
                  className="mt-0.5"
                />
                <Label
                  htmlFor="acceptTerms"
                  className="cursor-pointer font-normal leading-snug text-muted-foreground"
                >
                  I agree to the{' '}
                  <Link
                    to={paths.terms}
                    target="_blank"
                    rel="noreferrer"
                    className={termsLinkClass}
                  >
                    Terms<span className="sr-only"> (opens in a new tab)</span>
                  </Link>{' '}
                  and{' '}
                  <Link
                    to={paths.privacy}
                    target="_blank"
                    rel="noreferrer"
                    className={termsLinkClass}
                  >
                    Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
                  </Link>
                </Label>
              </div>
              {errors.acceptTerms && (
                <p id="acceptTerms-error" className="text-xs font-medium text-danger">
                  {errors.acceptTerms.message}
                </p>
              )}
            </div>
          )}
        />

        <FormError tone={message?.tone}>{message?.text ?? null}</FormError>

        <Button type="submit" className="mt-1 w-full" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Setting up…
            </>
          ) : (
            'Set up my company'
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="mx-auto"
          onClick={onBack}
          disabled={isPending}
        >
          Back
        </Button>
      </form>
    </>
  );
}
