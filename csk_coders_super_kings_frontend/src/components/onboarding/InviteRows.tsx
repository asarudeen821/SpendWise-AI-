import { Plus, X } from 'lucide-react';
import type { FieldErrors, UseFieldArrayReturn, UseFormRegister } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { INVITE_ROLES } from '@/lib/onboardingOptions';
import type { TeamStepInput } from '@/lib/validation/onboarding';
import { FieldError } from './shared';

/** Rows shown to start with. Later rows can be removed. */
export const STARTING_ROWS = 3;
export const MAX_INVITE_ROWS = 20;
/** Example names from the board, used as placeholders only. */
const EXAMPLE_NAMES = ['kavya', 'priya', 'meera'];

interface InviteRowsProps {
  rows: UseFieldArrayReturn<TeamStepInput, 'invites'>;
  register: UseFormRegister<TeamStepInput>;
  errors: FieldErrors<TeamStepInput>;
  /** Used in placeholders, e.g. kavya@acme.example. */
  companySlug: string;
}

export function InviteRows({ rows, register, errors, companySlug }: InviteRowsProps) {
  const { fields, append, remove } = rows;
  const domain = `${companySlug || 'company'}.example`;

  return (
    <div className="grid gap-3">
      <div
        className="hidden grid-cols-[minmax(0,1fr)_180px_40px] gap-3 text-sm font-semibold sm:grid"
        aria-hidden="true"
      >
        <span>Email</span>
        <span>Role</span>
      </div>
      <ul className="grid gap-4 sm:gap-3">
        {fields.map((field, index) => {
          const n = index + 1;
          const error = errors.invites?.[index]?.email?.message;
          const errorId = `invite-${index}-error`;
          return (
            <li key={field.id}>
              <div className="grid grid-cols-[minmax(0,1fr)_40px] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_180px_40px] sm:gap-3">
                <div className="col-start-1 grid gap-1.5">
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    placeholder={`${EXAMPLE_NAMES[index] ?? 'name'}@${domain}`}
                    aria-label={`Email for person ${n}`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    {...register(`invites.${index}.email`)}
                  />
                  <FieldError id={errorId}>{error}</FieldError>
                </div>
                <div className="col-span-1 col-start-1 row-start-2 sm:col-start-2 sm:row-start-1">
                  <NativeSelect
                    aria-label={`Role for person ${n}`}
                    {...register(`invites.${index}.role`)}
                  >
                    {INVITE_ROLES.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {index >= STARTING_ROWS ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-start-2 row-start-1 w-10 px-0 sm:col-start-3"
                    onClick={() => remove(index)}
                    aria-label={`Remove row ${n}`}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : (
                  <span aria-hidden="true" className="hidden sm:block" />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {fields.length < MAX_INVITE_ROWS && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-start text-primary"
          onClick={() => append({ email: '', role: 'APP_OWNER' })}
        >
          <Plus aria-hidden="true" />
          Add another person
        </Button>
      )}
    </div>
  );
}
