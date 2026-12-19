import { useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { PROFILE_ERROR, type Profile } from '@/api/profile';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { profileErrorText, useChangePassword } from '@/hooks/useProfile';
import { checkPassword } from '@/lib/passwordStrength';
import { passwordSchema, type PasswordValues } from '@/lib/validation/profile';
import { ProfileSection } from './ProfileSection';

const EMPTY: PasswordValues = { current: '', next: '', confirm: '' };

/** Change password (or set one, for accounts that only use Google or Microsoft). */
export function PasswordSection({ profile }: { profile: Profile }) {
  const change = useChangePassword();
  const { hasPassword, email } = profile;
  const schema = useMemo(() => passwordSchema(email, hasPassword), [email, hasPassword]);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors },
  } = useForm<PasswordValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const next = useWatch({ control, name: 'next' });
  const check = checkPassword(next ?? '', email);

  const onSubmit = handleSubmit((v) => {
    change.mutate(hasPassword ? { current: v.current, new: v.next } : { new: v.next }, {
      onSuccess: ({ otherSessionsRevoked: n }) => {
        reset(EMPTY);
        toast.success(
          `${hasPassword ? 'Password updated' : 'Password set'}.${
            n > 0 ? ` We signed you out on ${n} other ${n === 1 ? 'device' : 'devices'}.` : ''
          }`,
        );
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === PROFILE_ERROR.WRONG_PASSWORD) {
          setError('current', { message: "That password isn't right" }, { shouldFocus: true });
          return;
        }
        if (err instanceof ApiError && err.fields) {
          if (err.fields.current) setError('current', { message: err.fields.current });
          if (err.fields.new) setError('next', { message: err.fields.new });
          if (err.fields.current || err.fields.new) return;
        }
        toast.error(profileErrorText(err, "We couldn't update your password. Try again."));
      },
    });
  });

  const aria = (key: keyof PasswordValues, describedBy?: string) => ({
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby':
      [errors[key] ? `pw-${key}-error` : null, describedBy].filter(Boolean).join(' ') || undefined,
  });
  const errorText = (key: keyof PasswordValues) =>
    errors[key] && (
      <p id={`pw-${key}-error`} className="text-xs text-danger">
        {errors[key]?.message}
      </p>
    );

  return (
    <ProfileSection
      title="Change password"
      description={
        hasPassword
          ? 'You stay signed in here. Other devices are signed out.'
          : 'You sign in with Google or Microsoft. Set a password to sign in with your email too.'
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="grid gap-4">
        {/* Lets password managers save the new password against the right account */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        {hasPassword && (
          <div className="grid gap-1.5 sm:max-w-md">
            <Label htmlFor="pw-current">Current password</Label>
            <PasswordInput
              reveal="icon"
              id="pw-current"
              autoComplete="current-password"
              {...aria('current')}
              {...register('current')}
            />
            {errorText('current')}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="pw-next">New password</Label>
            <PasswordInput
              reveal="icon"
              id="pw-next"
              autoComplete="new-password"
              {...aria('next', 'pw-strength')}
              {...register('next')}
            />
            <PasswordStrength check={check} id="pw-strength" />
            {errorText('next')}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pw-confirm">Confirm new password</Label>
            <PasswordInput
              reveal="icon"
              id="pw-confirm"
              autoComplete="new-password"
              {...aria('confirm')}
              {...register('confirm')}
            />
            {errorText('confirm')}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">At least 10 characters, with a number.</p>
        <div className="flex justify-end">
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? 'Updating…' : hasPassword ? 'Update password' : 'Set password'}
          </Button>
        </div>
      </form>
    </ProfileSection>
  );
}
