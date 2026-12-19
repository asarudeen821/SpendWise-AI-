import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { CompanySettings } from '@/api/merchant';
import { InlineError } from '@/components/common/InlineError';
import { LogoUpload } from '@/components/onboarding/LogoUpload';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { settingsErrorText, useGeneralSettings, useSaveGeneral } from '@/hooks/useCompanySettings';
import { CURRENCIES, MONTHS, TIME_ZONES } from '@/lib/onboardingOptions';
import { financialYearLabel } from '@/lib/settings';
import { generalSchema, type GeneralInput, type GeneralValues } from '@/lib/validation/settings';

interface GeneralTabProps {
  companyId: string;
  canEdit: boolean;
  /** Told whether there are unsaved changes, so the page can ask before they are lost. */
  onDirtyChange?: (dirty: boolean) => void;
}

/** Logo, company name, currency, financial year and time zone. */
export function GeneralTab({ companyId, canEdit, onDirtyChange }: GeneralTabProps) {
  const settings = useGeneralSettings(companyId);

  if (settings.isPending) return <GeneralSkeleton />;
  if (settings.isError && !settings.data) {
    return (
      <InlineError
        message="We couldn't load your company details."
        onRetry={() => void settings.refetch()}
      />
    );
  }
  return canEdit ? (
    <GeneralForm companyId={companyId} settings={settings.data} onDirtyChange={onDirtyChange} />
  ) : (
    <GeneralReadOnly settings={settings.data} />
  );
}

const toValues = (s: CompanySettings): GeneralInput => ({
  name: s.name,
  currency: s.currency,
  timeZone: s.timeZone,
  fyStartMonth: s.fyStartMonth,
});

const fieldError = (id: string, message?: string) =>
  message ? (
    <p id={id} className="text-sm font-medium text-danger">
      {message}
    </p>
  ) : null;

function GeneralForm({
  companyId,
  settings,
  onDirtyChange,
}: {
  companyId: string;
  settings: CompanySettings;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const save = useSaveGeneral(companyId);
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<GeneralInput, unknown, GeneralValues>({
    resolver: zodResolver(generalSchema),
    // Follows the server (another admin's change, a refetch) without losing what is being typed
    values: toValues(settings),
    resetOptions: { keepDirtyValues: true },
  });

  const name = useWatch({ control, name: 'name' });

  // Unsaved changes: tell the page (it asks before switching tab or page), and have the browser
  // ask before closing or reloading the tab
  useEffect(() => {
    onDirtyChange?.(isDirty);
    if (!isDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const submit = (values: GeneralValues) => {
    if (!isDirty) {
      toast.info('Nothing has changed yet');
      return;
    }
    const before: GeneralValues = toValues(settings) as GeneralValues;
    const send = (v: GeneralValues) =>
      save.mutateAsync({ ...v, brandColour: settings.brandColour });

    send(values)
      .then((saved) => {
        reset(toValues(saved));
        toast.success('Company details saved', {
          action: {
            label: 'Undo',
            onClick: () =>
              void send(before)
                .then((restored) => {
                  reset(toValues(restored));
                  toast.success('Changes undone');
                })
                .catch((error: unknown) =>
                  toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
                ),
          },
        });
      })
      .catch(() => undefined); // shown under the form
  };

  return (
    <SettingsSection
      title="General"
      description="These apply to everyone in your company: how money and dates appear, and when the year starts."
    >
      <div className="grid gap-6">
        <LogoUpload
          companyId={companyId}
          logoUrl={settings.logoUrl}
          name={name || settings.name}
          colour={settings.brandColour}
        />

        <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-5">
          <div className="grid gap-1.5">
            <Label htmlFor="settings-name">Company name</Label>
            <Input
              id="settings-name"
              autoComplete="organization"
              maxLength={80}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? 'settings-name-error' : undefined}
              {...register('name')}
            />
            {fieldError('settings-name-error', errors.name?.message)}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <Label htmlFor="settings-currency">Currency</Label>
              <NativeSelect
                id="settings-currency"
                aria-invalid={errors.currency ? true : undefined}
                aria-describedby="settings-currency-hint"
                {...register('currency')}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
              <p id="settings-currency-hint" className="text-xs text-muted-foreground">
                Spend and savings are shown in this currency.
              </p>
              {fieldError('settings-currency-error', errors.currency?.message)}
            </div>

            <div className="grid content-start gap-1.5">
              <Label htmlFor="settings-fy">Financial year</Label>
              <NativeSelect
                id="settings-fy"
                aria-invalid={errors.fyStartMonth ? true : undefined}
                {...register('fyStartMonth', { valueAsNumber: true })}
              >
                {MONTHS.map((_m, i) => (
                  <option key={i + 1} value={i + 1}>
                    {financialYearLabel(i + 1)}
                  </option>
                ))}
              </NativeSelect>
              {fieldError('settings-fy-error', errors.fyStartMonth?.message)}
            </div>

            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="settings-tz">Time zone</Label>
              <NativeSelect
                id="settings-tz"
                aria-invalid={errors.timeZone ? true : undefined}
                aria-describedby="settings-tz-hint"
                {...register('timeZone')}
              >
                {TIME_ZONES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
              <p id="settings-tz-hint" className="text-xs text-muted-foreground">
                Used for renewal dates, reminders and the 9 am summary.
              </p>
              {fieldError('settings-tz-error', errors.timeZone?.message)}
            </div>
          </div>

          {save.isError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {settingsErrorText(save.error, "We couldn't save your changes. Try again.")}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
            {isDirty && (
              <Button
                type="button"
                variant="outline"
                onClick={() => reset(toValues(settings))}
                disabled={save.isPending}
              >
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </div>
    </SettingsSection>
  );
}

/** For roles that can't change settings: the same details, as text. */
function GeneralReadOnly({ settings }: { settings: CompanySettings }) {
  const rows: [string, string][] = [
    ['Company name', settings.name],
    ['Currency', CURRENCIES.find((c) => c.value === settings.currency)?.label ?? settings.currency],
    ['Financial year', financialYearLabel(settings.fyStartMonth)],
    [
      'Time zone',
      TIME_ZONES.find((t) => t.value === settings.timeZone)?.label ?? settings.timeZone,
    ],
  ];
  const initial = settings.name.trim().charAt(0).toUpperCase() || 'A';
  return (
    <SettingsSection
      title="General"
      description="Only owners and admins can change these. Ask one of them if something is wrong."
    >
      <div className="grid gap-6">
        <div className="flex items-center gap-4">
          <span
            className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-card font-heading text-2xl font-bold text-white"
            style={{ backgroundColor: settings.logoUrl ? undefined : settings.brandColour }}
          >
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={`${settings.name} logo`}
                className="size-full bg-card object-contain"
              />
            ) : (
              <span aria-hidden="true">{initial}</span>
            )}
          </span>
          <p className="text-sm font-semibold">Company logo</p>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="grid gap-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </SettingsSection>
  );
}

function GeneralSkeleton() {
  return (
    <div className="grid gap-5 rounded-card border border-border bg-card p-6" aria-hidden="true">
      <Skeleton className="h-6 w-32" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 rounded-card" />
        <Skeleton className="h-10 w-36" />
      </div>
      <Skeleton className="h-11 w-full" />
      <div className="grid gap-5 sm:grid-cols-2">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
