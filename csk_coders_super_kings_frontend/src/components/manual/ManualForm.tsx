import { zodResolver } from '@hookform/resolvers/zod';
import { FileUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import type { ManualKind, ManualValues } from '@/api/manual';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { dateFieldsOf, kindDef, type FieldDef } from '@/lib/manualKinds';
import { MANUAL_SCHEMAS, withIsoDates } from '@/lib/validation/manual';
import { CatalogueInput } from './CatalogueInput';
import { Field } from './Field';
import { PersonInput } from './PersonInput';

export const INVOICE_MAX_BYTES = 10 * 1024 * 1024;
const INVOICE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

export interface SubmitArgs {
  values: ManualValues;
  file: File | null;
  another: boolean;
}

interface Props {
  kind: ManualKind;
  departments: string[];
  /** Why saving is blocked right now, in words. Empty when it is not. */
  blockedReason: string;
  saving: boolean;
  /** A problem from the server after pressing Save. */
  serverError: string | null;
  onValues: (values: ManualValues) => void;
  onSubmit: (args: SubmitArgs) => void;
  onCancel: () => void;
  /** Bumped after "Save and add another" to clear the boxes. */
  resetKey: number;
}

/** One form for every kind: its sections and fields come from lib/manualKinds. */
export function ManualForm({
  kind,
  departments,
  blockedReason,
  saving,
  serverError,
  onValues,
  onSubmit,
  onCancel,
  resetKey,
}: Props) {
  const def = kindDef(kind);
  const form = useForm<ManualValues>({
    resolver: zodResolver(MANUAL_SCHEMAS[kind]) as unknown as Resolver<ManualValues>,
    defaultValues: def.defaults,
    mode: 'onBlur',
    reValidateMode: 'onChange',
  });
  const {
    register,
    watch,
    setValue,
    handleSubmit,
    reset,
    formState: { errors },
  } = form;
  const values = watch();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const again = useRef(false);

  const snapshot = JSON.stringify(values);
  useEffect(() => {
    onValues(withIsoDates(values, dateFieldsOf(kind)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  useEffect(() => {
    if (resetKey > 0) {
      reset(def.defaults);
      setFile(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const choose = (f: File | undefined) => {
    setFileError(null);
    if (!f) return setFile(null);
    if (!INVOICE_TYPES.includes(f.type)) return setFileError('Attach a PDF, PNG or JPG.');
    if (f.size > INVOICE_MAX_BYTES)
      return setFileError('That file is over 10 MB. Choose a smaller one.');
    setFile(f);
  };

  const control = (f: FieldDef) => {
    const id = `m-${f.name}`;
    const err = errors[f.name]?.message;
    const common = {
      id,
      'aria-invalid': err ? true : undefined,
      'aria-describedby': err ? `${id}-error` : f.hint ? `${id}-hint` : undefined,
    } as const;
    switch (f.type) {
      case 'catalogue':
        return (
          <CatalogueInput
            id={id}
            value={values[f.name] ?? ''}
            invalid={Boolean(err)}
            describedBy={common['aria-describedby']}
            showMatch={kind === 'subscription'}
            onChange={(v) => setValue(f.name, v, { shouldDirty: true })}
            onBlur={() => void form.trigger(f.name)}
            onPick={(app) => {
              setValue(f.name, app.name, { shouldDirty: true, shouldValidate: true });
              if (kind === 'subscription') {
                if (!values.vendor)
                  setValue('vendor', app.vendor, { shouldDirty: true, shouldValidate: true });
                if (!values.category) setValue('category', app.category, { shouldDirty: true });
              }
            }}
          />
        );
      case 'person':
        return <PersonInput text={values[f.name] ?? ''} {...common} {...register(f.name)} />;
      case 'select': {
        const choices =
          f.optionsFrom === 'departments'
            ? departments.map((d) => ({ value: d, label: d }))
            : (f.options ?? []);
        return (
          <NativeSelect {...common} {...register(f.name)}>
            <option value="">{f.required ? 'Choose…' : 'Not set'}</option>
            {choices.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        );
      }
      case 'date':
        return (
          <Input
            {...common}
            inputMode="numeric"
            placeholder="dd/mm/yyyy"
            autoComplete="off"
            {...register(f.name)}
          />
        );
      case 'number':
        return (
          <Input
            {...common}
            inputMode="decimal"
            autoComplete="off"
            placeholder={f.placeholder}
            {...register(f.name)}
          />
        );
      case 'email':
        return (
          <Input
            {...common}
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="name@company.com"
            {...register(f.name)}
          />
        );
      case 'file':
        return (
          <div className="grid gap-1.5">
            <input
              ref={fileInput}
              id={id}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              className="sr-only"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="justify-start"
              onClick={() => fileInput.current?.click()}
            >
              <FileUp aria-hidden="true" />
              <span className="truncate">{file ? file.name : 'Choose a file'}</span>
            </Button>
            {file ? (
              <button
                type="button"
                className="w-fit rounded text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setFile(null)}
              >
                Remove the file
              </button>
            ) : null}
          </div>
        );
      default:
        return (
          <Input {...common} autoComplete="off" placeholder={f.placeholder} {...register(f.name)} />
        );
    }
  };

  const submit = handleSubmit((v) =>
    onSubmit({ values: withIsoDates(v, dateFieldsOf(kind)), file, another: again.current }),
  );

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Add a ${def.label.toLowerCase()}`}
      className="grid gap-4"
    >
      {def.sections.map((s) => (
        <Card key={s.title} className="p-5">
          <h3 className="font-heading text-base font-semibold">{s.title}</h3>
          {s.blurb ? <p className="mt-0.5 text-sm text-muted-foreground">{s.blurb}</p> : null}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {s.fields
              .filter((f) => !f.showWhen || f.showWhen(values))
              .map((f) => (
                <Field
                  key={f.name}
                  id={`m-${f.name}`}
                  label={f.label}
                  required={f.required}
                  error={
                    f.type === 'file'
                      ? (fileError ?? undefined)
                      : (errors[f.name]?.message as string | undefined)
                  }
                  hint={f.hint}
                >
                  {control(f)}
                </Field>
              ))}
          </div>
        </Card>
      ))}

      {serverError ? (
        <p
          role="alert"
          className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
        >
          {serverError}
        </p>
      ) : null}
      {blockedReason ? (
        <p role="status" className="text-sm font-medium text-warning">
          {blockedReason}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          disabled={saving || Boolean(blockedReason)}
          onClick={() => (again.current = false)}
        >
          Save
        </Button>
        <Button
          type="submit"
          variant="outline"
          disabled={saving || Boolean(blockedReason)}
          onClick={() => (again.current = true)}
        >
          Save and add another
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">* Required</span>
      </div>
    </form>
  );
}
