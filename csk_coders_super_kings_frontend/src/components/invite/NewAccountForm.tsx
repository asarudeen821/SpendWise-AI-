import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/api/api';
import type { AcceptInviteBody } from '@/api/inviteAccept';
import { Field, ServerError } from '@/components/applications/ApplicationDialogs';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { SsoButtons } from '@/components/auth/SsoButtons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { checkPassword, hasNumber, usesEmail } from '@/lib/passwordStrength';

/** The invite API's rules: 8+ characters with a number (validators/onboarding.ts acceptInviteBody). */
export const INVITE_PASSWORD_MIN = 8;

const schema = (email: string) =>
  z
    .object({
      fullName: z
        .string()
        .trim()
        .min(1, 'Enter your full name')
        .max(100, 'Use 100 characters or fewer'),
      password: z
        .string()
        .min(1, { message: 'Choose a password', abort: true })
        .min(INVITE_PASSWORD_MIN, `Use at least ${INVITE_PASSWORD_MIN} characters`)
        .max(200, 'Use 200 characters or fewer')
        .refine(hasNumber, 'Include at least one number'),
    })
    .superRefine((values, ctx) => {
      if (usesEmail(values.password, email)) {
        ctx.addIssue({
          code: 'custom',
          path: ['password'],
          message: "Don't use your email as your password",
        });
      }
    });

type Values = z.infer<ReturnType<typeof schema>>;

interface NewAccountFormProps {
  email: string;
  companyName: string;
  /** Where Google / Microsoft sign-up comes back to. */
  returnTo: string;
  pending: boolean;
  error: unknown;
  onSubmit: (body: Required<AcceptInviteBody>) => void;
}

/** Signed out with no account yet: full name + password creates it and joins in one go. */
export function NewAccountForm({
  email,
  companyName,
  returnTo,
  pending,
  error,
  onSubmit,
}: NewAccountFormProps) {
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema(email)),
    defaultValues: { fullName: '', password: '' },
  });
  const password = useWatch({ control, name: 'password' });

  // The server's per-field messages go under the matching field
  const fieldErrors = error instanceof ApiError ? error.fields : undefined;
  useEffect(() => {
    if (fieldErrors?.fullName) setError('fullName', { message: fieldErrors.fullName });
    if (fieldErrors?.password) setError('password', { message: fieldErrors.password });
  }, [fieldErrors, setError]);
  const showServerError = Boolean(error) && !fieldErrors?.fullName && !fieldErrors?.password;

  return (
    <div className="grid gap-5">
      <SsoButtons intent="signup" iconOnly next={returnTo} />
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        <span>or create a password</span>
        <Separator className="flex-1" />
      </div>

      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit((values) =>
          onSubmit({ fullName: values.fullName.trim(), password: values.password }),
        )}
      >
        <Field id="invite-email" label="Email">
          <Input id="invite-email" value={email} readOnly disabled autoComplete="email" />
        </Field>

        <Field id="fullName" label="Full name" error={errors.fullName?.message}>
          <Input
            id="fullName"
            autoComplete="name"
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={errors.fullName ? 'fullName-error' : undefined}
            {...register('fullName')}
          />
        </Field>

        <Field id="password" label="Password" error={errors.password?.message}>
          <PasswordInput
            id="password"
            reveal="icon"
            autoComplete="new-password"
            placeholder={`At least ${INVITE_PASSWORD_MIN} characters, with a number`}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={
              errors.password ? 'password-error password-strength' : 'password-strength'
            }
            {...register('password')}
          />
          <PasswordStrength
            check={checkPassword(password, email, INVITE_PASSWORD_MIN)}
            id="password-strength"
          />
        </Field>

        {showServerError && (
          <ServerError error={error} fallback="We couldn't join you just now. Try again." />
        )}

        <Button type="submit" className="h-11 w-full" disabled={pending}>
          {pending ? 'Joining…' : `Join ${companyName}`}
        </Button>
      </form>
    </div>
  );
}
