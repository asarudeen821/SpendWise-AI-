import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import {
  companyKeys,
  getCompanySettings,
  updateCompanySettings,
  type CompanySettings,
} from '@/api/merchant';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { CURRENCIES, MONTHS, TIME_ZONES } from '@/lib/onboardingOptions';
import { session } from '@/lib/session';
import {
  companyStepSchema,
  type CompanyStepInput,
  type CompanyStepValues,
} from '@/lib/validation/onboarding';
import { BrandColourPicker } from './BrandColourPicker';
import { LogoUpload } from './LogoUpload';
import { errorText } from './helpers';
import { FieldError, LoadError, SkeletonBlock } from './shared';
import { StepFooter } from './StepFooter';
import { StepHeader } from './StepHeader';

interface CompanyStepProps {
  companyId: string;
  onDone: () => void;
}

/** Step 1 · "Tell us about your company". */
export function CompanyStep({ companyId, onDone }: CompanyStepProps) {
  const settings = useQuery({
    queryKey: companyKeys.settings(companyId),
    queryFn: getCompanySettings,
  });

  return (
    <div>
      <StepHeader
        step={1}
        title="Tell us about your company"
        subtitle="This sets how money and dates appear for everyone in your company."
        documentTitle="Set up your company"
      />
      <div className="mt-8">
        {settings.isPending ? (
          <CompanyFormSkeleton />
        ) : settings.isError ? (
          <LoadError
            message="We couldn't load your company details."
            onRetry={() => void settings.refetch()}
          />
        ) : (
          <CompanyForm companyId={companyId} settings={settings.data} onDone={onDone} />
        )}
      </div>
    </div>
  );
}

function CompanyForm({
  companyId,
  settings,
  onDone,
}: CompanyStepProps & { settings: CompanySettings }) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<CompanyStepInput, unknown, CompanyStepValues>({
    resolver: zodResolver(companyStepSchema),
    defaultValues: {
      name: settings.name,
      brandColour: settings.brandColour,
      currency: settings.currency,
      timeZone: settings.timeZone,
      fyStartMonth: settings.fyStartMonth,
    },
  });

  const save = useMutation({
    mutationFn: updateCompanySettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(companyKeys.settings(companyId), saved);
      // Keep the name shown elsewhere (sidebar, company picker) in step
      const current = session.get();
      if (current.accessToken && current.user) {
        session.signIn({
          accessToken: current.accessToken,
          user: current.user,
          memberships: current.memberships.map((m) =>
            m.companyId === companyId ? { ...m, name: saved.name } : m,
          ),
        });
      }
      toast.success('Company details saved');
      onDone();
    },
  });

  const name = watch('name') ?? '';
  const colour = watch('brandColour') ?? settings.brandColour;

  return (
    <form noValidate onSubmit={handleSubmit((values) => save.mutate(values))}>
      <Card className="grid gap-6 p-5 sm:p-6">
        <LogoUpload
          companyId={companyId}
          logoUrl={settings.logoUrl}
          name={name || settings.name}
          colour={colour}
        />
        <BrandColourPicker field={register('brandColour')} />

        <div className="grid gap-2">
          <Label htmlFor="company-name">Company name</Label>
          <Input
            id="company-name"
            autoComplete="organization"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'company-name-error' : undefined}
            {...register('name')}
          />
          <FieldError id="company-name-error">{errors.name?.message}</FieldError>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="currency">Currency</Label>
            <NativeSelect id="currency" {...register('currency')}>
              {CURRENCIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="time-zone">Time zone</Label>
            <NativeSelect id="time-zone" {...register('timeZone')}>
              {TIME_ZONES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="grid gap-2 sm:max-w-[calc(50%-12px)]">
          <Label htmlFor="fy-start">Financial year starts in</Label>
          <NativeSelect id="fy-start" {...register('fyStartMonth', { valueAsNumber: true })}>
            {MONTHS.map((month, index) => (
              <option key={month} value={index + 1}>
                {month}
              </option>
            ))}
          </NativeSelect>
        </div>
      </Card>

      <FormError className="mt-4">
        {save.isError
          ? errorText(save.error, "We couldn't save your company details. Try again.")
          : null}
      </FormError>

      <StepFooter>
        <Button type="submit" disabled={save.isPending} className="w-full sm:w-auto">
          {save.isPending ? 'Saving…' : 'Continue'}
        </Button>
      </StepFooter>
    </form>
  );
}

function CompanyFormSkeleton() {
  return (
    <Card className="grid gap-6 p-5 sm:p-6" aria-busy="true">
      <span className="sr-only">Loading your company details…</span>
      <div className="flex items-center gap-4">
        <SkeletonBlock className="size-16 rounded-card" />
        <div className="grid flex-1 gap-2">
          <SkeletonBlock className="h-3 w-1/3" />
          <SkeletonBlock className="h-9 w-32" />
        </div>
      </div>
      <SkeletonBlock className="h-9 w-56" />
      <SkeletonBlock className="h-11 w-full" />
      <div className="grid gap-6 sm:grid-cols-2">
        <SkeletonBlock className="h-11" />
        <SkeletonBlock className="h-11" />
      </div>
      <SkeletonBlock className="h-11 w-1/2" />
    </Card>
  );
}
