import type { ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSignIn, type SignInError } from '@/hooks/useSignIn';
import { env } from '@/lib/env';
import { paths } from '@/lib/paths';
import { signInDefaults, signInSchema, type SignInValues } from '@/lib/validation/signIn';
import { FormError } from './FormError';
import { PasswordInput } from './PasswordInput';

const resetLink = (
  <Link to={paths.forgotPassword} className="underline underline-offset-2 hover:no-underline">
    reset your password
  </Link>
);

const ERROR_TEXT: Record<SignInError, ReactNode> = {
  mismatch: <>That email and password don't match. Try again or {resetLink}.</>,
  locked: <>Too many tries. Wait 15 minutes or {resetLink}.</>,
  network: <>We couldn't reach SpendWise. Check your connection and try again.</>,
};

export function SignInForm() {
  const { signIn, isPending, error, setError, clearError } = useSignIn();
  // Sign up sends people here with ?email= when the address already has an account
  const [searchParams] = useSearchParams();
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { ...signInDefaults, email: searchParams.get('email') ?? '' },
  });

  const onSubmit = async (values: SignInValues) => {
    const failure = await signIn(values);
    if (failure === 'mismatch' || failure === 'locked') {
      // Keep the email, clear the password and put the cursor back in it
      setValue('password', '');
      setFocus('password');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate aria-busy={isPending} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="email">Email address</Label>
        <Input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          placeholder="you@gmail.com or name@company.com"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email', { onChange: clearError })}
        />
        {errors.email && (
          <p id="email-error" className="text-xs font-medium text-danger">
            {errors.email.message}
          </p>
        )}
      </div>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="password">Password</Label>
          <Link
            to={paths.forgotPassword}
            className="rounded-sm text-xs font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          id="password"
          reveal="icon"
          autoComplete="current-password"
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? 'password-error' : undefined}
          {...register('password', { onChange: clearError })}
        />
        {errors.password && (
          <p id="password-error" className="text-xs font-medium text-danger">
            {errors.password.message}
          </p>
        )}
      </div>

      <Controller
        control={control}
        name="remember"
        render={({ field }) => (
          <div className="flex items-center gap-2.5">
            <Checkbox
              id="remember"
              ref={field.ref}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <Label htmlFor="remember" className="cursor-pointer font-normal text-muted-foreground">
              Keep me signed in on this device
            </Label>
          </div>
        )}
      />

      <Button type="submit" className="mt-1 w-full" disabled={isPending}>
        {isPending ? (
          <>
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Signing in…
          </>
        ) : (
          'Sign in'
        )}
      </Button>

      <FormError>{error ? ERROR_TEXT[error] : null}</FormError>

      {/* Design-board helper so reviewers can see the error state. Dev builds only. */}
      {env.isDev && (
        <button
          type="button"
          onClick={() => setError('mismatch')}
          className="mx-auto rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Preview the wrong-password message
        </button>
      )}

      <p className="text-center text-xs text-muted-foreground">
        New to SpendWise?{' '}
        <Link
          to={paths.signup}
          className="rounded-sm font-semibold text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Add your company for free
        </Link>
      </p>
    </form>
  );
}
