import { useMemo, type ChangeEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { LANGUAGE_CODES, type Profile, type ProfileUpdate } from '@/api/profile';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { profileErrorText, useUpdateProfile } from '@/hooks/useProfile';
import {
  applyPhoneInput,
  cleanPhoneInput,
  finishPhoneDraft,
  formatPhone,
  isPhoneDraft,
  OTHER_COUNTRY,
  parsePhone,
  PHONE_COUNTRIES,
  phoneCountry,
  phoneProblem,
  toE164,
} from '@/lib/phone';
import { cn } from '@/lib/utils';
import { detailsSchema, LANGUAGE_LABEL, type DetailsValues } from '@/lib/validation/profile';
import { ProfileSection } from './ProfileSection';

const toValues = (p: Profile): DetailsValues => {
  const phone = parsePhone(p.phone);
  return {
    name: p.name,
    jobTitle: p.jobTitle ?? '',
    phoneCountry: phone.country,
    phone: phone.number,
    language: p.language,
  };
};

/** What the API stores for each form value. */
const toUpdate = (v: DetailsValues): Required<ProfileUpdate> => ({
  name: v.name.trim(),
  jobTitle: v.jobTitle.trim() || null,
  phone: toE164(v.phone, v.phoneCountry),
  language: v.language,
});

const FIELDS = ['name', 'jobTitle', 'phone', 'language'] as const;

/** Under the phone box: progress while typing, then what will be saved. */
function phoneHint(number: string, iso: string): string {
  const country = phoneCountry(iso);
  if (!number) {
    return country === OTHER_COUNTRY
      ? 'Optional. Start with the country code.'
      : `Optional. ${country.max} digits, e.g. ${country.example}`;
  }
  if (isPhoneDraft(number)) return 'Keep typing: the country code, then the number';
  if (phoneProblem(number, iso) === null) return `Saved as ${formatPhone(number, iso)}`;
  return `${number.length} of ${country.max} digits`;
}

/** Name, job title, phone and language. Only changed fields are sent; Undo puts them back. */
export function DetailsSection({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const values = useMemo(() => toValues(profile), [profile]);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    trigger,
    reset,
    formState: { errors, isDirty, touchedFields, isSubmitted },
  } = useForm<DetailsValues>({
    resolver: zodResolver(detailsSchema),
    // A field is checked when you leave it, then again on every change: errors appear and clear live
    mode: 'onTouched',
    // Follows the server copy (another tab may change it) but keeps what's being typed
    values,
    resetOptions: { keepDirtyValues: true },
  });
  const [country, phone] = useWatch({ control, name: ['phoneCountry', 'phone'] });

  const onSubmit = handleSubmit((form) => {
    const next = toUpdate(form);
    const before = toUpdate(values);
    const changed = FIELDS.filter((key) => next[key] !== before[key]);
    if (changed.length === 0)
      return void toast.info('Nothing to save. Your details are up to date.');

    const body: ProfileUpdate = Object.fromEntries(changed.map((k) => [k, next[k]]));
    const undo: ProfileUpdate = Object.fromEntries(changed.map((k) => [k, before[k]]));

    // After a save or an undo the server's copy is the truth: drop the 'being typed' marks so the
    // form shows it (keepDirtyValues would otherwise keep the old typed text)
    update.mutate(body, {
      onSuccess: (saved) => {
        reset(toValues(saved), { keepDirtyValues: false });
        toast.success('Your details are saved', {
          action: {
            label: 'Undo',
            onClick: () =>
              update.mutate(undo, {
                onSuccess: (restored) => {
                  reset(toValues(restored), { keepDirtyValues: false });
                  toast.success('Change undone');
                },
                onError: (e) =>
                  toast.error(profileErrorText(e, "We couldn't undo that. Try again.")),
              }),
          },
        });
      },
      onError: (err) => {
        if (err instanceof ApiError && err.fields) {
          for (const key of FIELDS) {
            const message = err.fields[key];
            if (message) setError(key, { message });
          }
        }
        toast.error(profileErrorText(err, "We couldn't save your details. Try again."));
      },
    });
  });

  /** A new country: keep the digits, cut to its length, and re-check if already checked once. */
  const countryField = register('phoneCountry', {
    onChange: (e: ChangeEvent<HTMLSelectElement>) => {
      const current = getValues('phone');
      // A "+..." draft is left as it is; anything else is re-cut to the new country's length
      const cleaned = isPhoneDraft(current)
        ? current
        : cleanPhoneInput(current, e.target.value, current);
      if (cleaned !== current) setValue('phone', cleaned, { shouldDirty: true });
      if (touchedFields.phone || isSubmitted) void trigger('phone');
    },
  });

  const aria = (key: keyof DetailsValues) => ({
    id: `profile-${key}`,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `profile-${key}-error` : undefined,
  });
  const errorText = (key: keyof DetailsValues) =>
    errors[key] && (
      <p id={`profile-${key}-error`} className="text-xs text-danger">
        {errors[key]?.message}
      </p>
    );

  const phoneError = errors.phone?.message;

  return (
    <ProfileSection
      title="Your details"
      description="Your email can't be changed here. Ask support if it needs to change."
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="profile-name">Full name</Label>
            <Input {...aria('name')} autoComplete="name" {...register('name')} />
            {errorText('name')}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="profile-jobTitle">Job title</Label>
            <Input
              {...aria('jobTitle')}
              autoComplete="organization-title"
              placeholder="e.g. Finance manager"
              {...register('jobTitle')}
            />
            {errorText('jobTitle')}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="profile-phone">Phone</Label>
            <div className="flex gap-2">
              <div className="w-[132px] shrink-0">
                <NativeSelect
                  id="profile-phoneCountry"
                  aria-label="Country code"
                  autoComplete="tel-country-code"
                  {...countryField}
                >
                  {PHONE_COUNTRIES.map((c) => (
                    <option key={c.iso} value={c.iso}>
                      {c.iso} +{c.dialCode}
                    </option>
                  ))}
                  <option value={OTHER_COUNTRY.iso}>Other +</option>
                </NativeSelect>
              </div>
              <Controller
                control={control}
                name="phone"
                render={({ field }) => (
                  <Input
                    ref={field.ref}
                    name={field.name}
                    id="profile-phone"
                    value={field.value}
                    onBlur={() => {
                      // An unfinished "+..." number is settled when leaving the box
                      if (isPhoneDraft(field.value)) {
                        const done = finishPhoneDraft(field.value, country);
                        if (done.country !== country) {
                          setValue('phoneCountry', done.country, { shouldDirty: true });
                        }
                        field.onChange(done.number);
                      }
                      field.onBlur();
                    }}
                    onChange={(e) => {
                      // Digits only, capped at the country's length; a typed or pasted
                      // "+44 7400 123456" switches the country as well
                      const next = applyPhoneInput(e.target.value, country, field.value);
                      if (next.country !== country) {
                        setValue('phoneCountry', next.country, { shouldDirty: true });
                      }
                      field.onChange(next.number);
                    }}
                    type="tel"
                    inputMode="numeric"
                    autoComplete={country === OTHER_COUNTRY.iso ? 'tel' : 'tel-national'}
                    placeholder={phoneCountry(country).example}
                    aria-invalid={phoneError ? true : undefined}
                    aria-describedby="profile-phone-hint"
                    className="min-w-0"
                  />
                )}
              />
            </div>
            <p
              id="profile-phone-hint"
              aria-live="polite"
              className={cn('text-xs', phoneError ? 'text-danger' : 'text-muted-foreground')}
            >
              {phoneError ?? phoneHint(phone ?? '', country ?? '')}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="profile-language">Language</Label>
            <NativeSelect {...aria('language')} {...register('language')}>
              {LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_LABEL[code]}
                </option>
              ))}
            </NativeSelect>
            {errorText('language')}
          </div>
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={update.isPending || !isDirty}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </ProfileSection>
  );
}
