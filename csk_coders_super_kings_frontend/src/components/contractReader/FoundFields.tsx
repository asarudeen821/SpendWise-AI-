import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Check, CheckCircle2 } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Controller, useForm, useWatch, type FieldPath } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/api/api';
import type {
  ExtractJob,
  FoundField,
  FoundFields as Found,
  SaveFromJob,
} from '@/api/contractReader';
import type { Subscription } from '@/api/subscriptions';
import { Field, ServerError } from '@/components/applications/ApplicationDialogs';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { FIELD_LABEL } from './readerFormat';

/** The form's fields, and the found value each one starts from. */
const KEYS = [
  'vendor',
  'app',
  'startDate',
  'endDate',
  'renewalDate',
  'noticeDays',
  'pricePerSeat',
  'seats',
  'autoRenew',
] as const;
type Key = (typeof KEYS)[number];
const FORM_NAME: Record<Key, FormField> = {
  vendor: 'vendorName',
  app: 'subscriptionId',
  startDate: 'startDate',
  endDate: 'endDate',
  renewalDate: 'renewalDate',
  noticeDays: 'noticeDays',
  pricePerSeat: 'pricePerSeat',
  seats: 'seats',
  autoRenew: 'autoRenew',
};
/** The API's field names (in 400 answers) back to the form's. */
const FROM_API: Record<string, FormField> = {
  'fields.vendorName': 'vendorName',
  subscriptionId: 'subscriptionId',
  'fields.startDate': 'startDate',
  'fields.endDate': 'endDate',
  'fields.renewalDate': 'renewalDate',
  'fields.noticeDays': 'noticeDays',
  'fields.pricePerSeat': 'pricePerSeat',
  'fields.seats': 'seats',
};

const CHECK_MESSAGE = "Check this value, or tick it if it's right";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const schemaFor = (checks: readonly Key[]) =>
  z
    .object({
      vendorName: z
        .string()
        .trim()
        .min(1, 'Enter the vendor')
        .max(120, 'Keep the vendor under 120 characters'),
      subscriptionId: z.string().min(1, 'Choose the app this contract is for'),
      startDate: z.string().regex(DATE, 'Enter the start date'),
      endDate: z.string().regex(DATE, 'Enter the end date'),
      renewalDate: z.union([
        z.literal(''),
        z.string().regex(DATE, 'Enter a date, or leave it empty'),
      ]),
      noticeDays: z.coerce
        .number({ error: 'Enter the notice period in days' })
        .int('Notice is a whole number of days')
        .min(0, 'Notice cannot be negative')
        .max(365, 'Notice is at most 365 days'),
      pricePerSeat: z.coerce
        .number({ error: 'Enter the price per seat' })
        .positive('Price per seat must be more than 0'),
      seats: z.coerce
        .number({ error: 'Enter the number of seats' })
        .int('Seats is a whole number')
        .min(1, 'Enter at least 1 seat'),
      autoRenew: z.boolean(),
      confirmed: z.record(z.string(), z.boolean()),
    })
    .superRefine((v, ctx) => {
      if (DATE.test(v.startDate) && DATE.test(v.endDate) && v.endDate <= v.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'End date must be after the start date',
        });
      }
      // Every "Check this" field must be changed or ticked before saving.
      for (const key of checks) {
        if (!v.confirmed[key])
          ctx.addIssue({ code: 'custom', path: [FORM_NAME[key]], message: CHECK_MESSAGE });
      }
    });

type Values = z.input<ReturnType<typeof schemaFor>>;
type Parsed = z.output<ReturnType<typeof schemaFor>>;
/** Every form field but the ticks. */
type FormField = Exclude<keyof Values, 'confirmed'>;

const text = (f: FoundField<string | number> | undefined) =>
  f?.value === null || f?.value === undefined ? '' : String(f.value);

function Tag({ flag, confirmed }: { flag: 'HIGH' | 'CHECK'; confirmed: boolean }) {
  if (flag === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
        <CheckCircle2 className="size-3.5" aria-hidden="true" /> High
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
        confirmed ? 'bg-success/10 text-success' : 'bg-warning-soft text-warning',
      )}
    >
      {confirmed ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <AlertTriangle className="size-3.5" aria-hidden="true" />
      )}
      {confirmed ? 'Checked' : 'Check this'}
    </span>
  );
}

interface Props {
  job: ExtractJob & { fields: Found };
  subscriptions: Subscription[] | undefined;
  subscriptionsLoading: boolean;
  saving: boolean;
  saveError: unknown;
  onSave: (body: SaveFromJob) => void;
  onAnotherFile: () => void;
  /** "Found on page 4" shows that page in the preview. */
  onShowPage: (page: number) => void;
}

/** Step 3, right side: the terms found, each editable, tagged High or "Check this", with where it was found. */
export function FoundFields({
  job,
  subscriptions,
  subscriptionsLoading,
  saving,
  saveError,
  onSave,
  onAnotherFile,
  onShowPage,
}: Props) {
  const f = job.fields;
  const checks = useMemo(() => KEYS.filter((k) => f[k].flag === 'CHECK'), [f]);
  const schema = useMemo(() => schemaFor(checks), [checks]);
  const matched = job.match.subscription?.id ?? '';

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    setError,
    formState: { errors, submitCount },
  } = useForm<Values, unknown, Parsed>({
    resolver: zodResolver(schema),
    defaultValues: {
      vendorName: f.vendor.value ?? job.match.vendor?.name ?? '',
      subscriptionId: subscriptions?.some((s) => s.id === matched) ? matched : '',
      startDate: f.startDate.value ?? '',
      endDate: f.endDate.value ?? '',
      renewalDate: f.renewalDate.value ?? '',
      noticeDays: text(f.noticeDays),
      pricePerSeat: text(f.pricePerSeat),
      seats: text(f.seats),
      autoRenew: f.autoRenew.value ?? false,
      confirmed: {},
    },
  });
  const confirmed = useWatch({ control, name: 'confirmed' });

  /** Changing a value counts as checking it. */
  const confirm = (key: Key, on = true) =>
    setValue(`confirmed.${key}` as FieldPath<Values>, on, { shouldValidate: submitCount > 0 });

  const onSubmit = handleSubmit((v) =>
    onSave({
      jobId: job.id,
      subscriptionId: v.subscriptionId,
      fields: {
        vendorName: v.vendorName.trim(),
        startDate: v.startDate,
        endDate: v.endDate,
        renewalDate: v.renewalDate || null,
        noticeDays: v.noticeDays,
        pricePerSeat: v.pricePerSeat,
        seats: v.seats,
        autoRenew: v.autoRenew,
      },
    }),
  );

  // A 400 from the API lands on its field.
  useEffect(() => {
    if (!(saveError instanceof ApiError) || saveError.status !== 400 || !saveError.fields) return;
    for (const [apiName, message] of Object.entries(saveError.fields)) {
      const name = FROM_API[apiName];
      if (name) setError(name, { message });
    }
  }, [saveError, setError]);

  // The matched subscription is chosen once the list has loaded (unless someone chose already).
  useEffect(() => {
    if (matched && !getValues('subscriptionId') && subscriptions?.some((s) => s.id === matched)) {
      setValue('subscriptionId', matched);
    }
  }, [matched, subscriptions, getValues, setValue]);

  const id = (key: Key) => `found-${key}`;
  const describe = (key: Key) => {
    const name = FORM_NAME[key];
    return {
      id: id(key),
      'aria-invalid': errors[name] ? true : undefined,
      'aria-describedby': [errors[name] ? `${id(key)}-error` : null, `${id(key)}-source`]
        .filter(Boolean)
        .join(' '),
    };
  };

  /** The tag, the tick for "Check this" values, and where the value was found. */
  const meta = (key: Key) => {
    const found = f[key];
    const isChecked = Boolean(confirmed[key]);
    return (
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Tag flag={found.flag} confirmed={isChecked} />
          {found.flag === 'CHECK' && (
            <button
              type="button"
              aria-pressed={isChecked}
              onClick={() => confirm(key, !isChecked)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isChecked
                  ? 'border-success/40 bg-success/10 text-success'
                  : 'border-border bg-card text-foreground hover:bg-muted',
              )}
            >
              <Check className="size-3.5" aria-hidden="true" />
              {isChecked ? 'Ticked as right' : `${FIELD_LABEL[key]} is right`}
            </button>
          )}
        </div>
        <p id={`${id(key)}-source`} className="text-xs text-muted-foreground">
          {found.quote && found.page ? (
            <>
              <button
                type="button"
                onClick={() => onShowPage(found.page!)}
                className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Found on page {found.page}
              </button>
              : “{found.quote}”
            </>
          ) : found.quote ? (
            <>Found: “{found.quote}”</>
          ) : (
            'Not found in the document. Enter it from the contract.'
          )}
        </p>
      </div>
    );
  };

  const errorOf = (key: Key) => errors[FORM_NAME[key]]?.message;
  const input = (
    key: Exclude<Key, 'app' | 'autoRenew'>,
    type: string,
    extra: Record<string, string> = {},
  ) => (
    <Input
      type={type}
      {...describe(key)}
      {...extra}
      {...register(FORM_NAME[key], { onChange: () => confirm(key) })}
    />
  );

  const currency = f.currency.value;
  const subscriptionOptions = subscriptions ?? [];

  return (
    <Card className="p-5">
      <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="What we found">
        <div className="grid gap-1">
          <h2 className="font-heading text-lg font-semibold">What we found</h2>
          <p className="text-sm text-muted-foreground">
            {checks.length === 0
              ? 'Everything was clear. Have a quick look, then save.'
              : `${checks.length} ${checks.length === 1 ? 'value needs' : 'values need'} a check: change it, or tick it if it's right.`}
          </p>
          {job.source === 'rules' ? (
            <p className="text-xs text-muted-foreground">
              Found by pattern matching, not the AI model. Check each value.
            </p>
          ) : job.source ? (
            <p className="text-xs text-muted-foreground">
              Read by {job.source === 'gemini' ? 'Gemini' : 'Groq'}.
            </p>
          ) : null}
        </div>

        <Field id={id('vendor')} label={FIELD_LABEL.vendor} error={errorOf('vendor')}>
          {input('vendor', 'text', { autoComplete: 'off' })}
          {meta('vendor')}
        </Field>

        <Field
          id={id('app')}
          label={FIELD_LABEL.app}
          error={errorOf('app')}
          hint={
            job.match.subscription
              ? undefined
              : f.app.value
                ? `The contract says "${f.app.value}". Choose the subscription it is for.`
                : undefined
          }
        >
          <NativeSelect
            {...describe('app')}
            disabled={subscriptionsLoading}
            {...register('subscriptionId', { onChange: () => confirm('app') })}
          >
            <option value="">
              {subscriptionsLoading ? 'Loading your subscriptions…' : 'Choose a subscription'}
            </option>
            {subscriptionOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
          {meta('app')}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id={id('startDate')} label={FIELD_LABEL.startDate} error={errorOf('startDate')}>
            {input('startDate', 'date')}
            {meta('startDate')}
          </Field>
          <Field id={id('endDate')} label={FIELD_LABEL.endDate} error={errorOf('endDate')}>
            {input('endDate', 'date')}
            {meta('endDate')}
          </Field>
          <Field
            id={id('renewalDate')}
            label={FIELD_LABEL.renewalDate}
            error={errorOf('renewalDate')}
          >
            {input('renewalDate', 'date')}
            {meta('renewalDate')}
          </Field>
          <Field id={id('noticeDays')} label={FIELD_LABEL.noticeDays} error={errorOf('noticeDays')}>
            {input('noticeDays', 'number', { inputMode: 'numeric', min: '0', max: '365' })}
            {meta('noticeDays')}
          </Field>
          <Field
            id={id('pricePerSeat')}
            label={FIELD_LABEL.pricePerSeat}
            error={errorOf('pricePerSeat')}
            hint={
              currency && currency !== 'INR'
                ? `The contract is in ${currency}. Enter the price in rupees.`
                : undefined
            }
          >
            {input('pricePerSeat', 'number', { inputMode: 'decimal', min: '0', step: '0.01' })}
            {meta('pricePerSeat')}
          </Field>
          <Field id={id('seats')} label={FIELD_LABEL.seats} error={errorOf('seats')}>
            {input('seats', 'number', { inputMode: 'numeric', min: '1' })}
            {meta('seats')}
          </Field>
        </div>

        <Field id={id('autoRenew')} label={FIELD_LABEL.autoRenew} error={errorOf('autoRenew')}>
          <Controller
            control={control}
            name="autoRenew"
            render={({ field }) => (
              <div className="flex items-center gap-3">
                <Switch
                  id={id('autoRenew')}
                  aria-describedby={`${id('autoRenew')}-source`}
                  checked={field.value}
                  onCheckedChange={(on) => {
                    field.onChange(on);
                    confirm('autoRenew');
                  }}
                />
                <span className="text-sm">
                  {field.value ? 'Yes, unless notice is given' : 'No, it ends on the end date'}
                </span>
              </div>
            )}
          />
          {meta('autoRenew')}
        </Field>

        <ServerError
          error={saveError instanceof ApiError && saveError.status === 400 ? null : saveError}
          fallback="We couldn't save the contract. Try again."
        />

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={saving}
            onClick={onAnotherFile}
          >
            Upload a different file
          </Button>
          <Button type="submit" className="h-11" disabled={saving}>
            {saving ? 'Saving…' : 'Looks right, save'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
