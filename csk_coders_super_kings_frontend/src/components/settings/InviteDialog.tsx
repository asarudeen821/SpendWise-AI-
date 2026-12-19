import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { Member } from '@/api/settings';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { settingsErrorText, useInvitePeople } from '@/hooks/useCompanySettings';
import { INVITE_ROLES } from '@/lib/onboardingOptions';
import { INVITE_VALID_DAYS, splitEmails } from '@/lib/settings';
import { inviteSchema, type InviteValues } from '@/lib/validation/settings';

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  companyName: string;
  members: readonly Member[];
}

/** "Invite people": several emails, one role. The form is fresh every time the dialog opens. */
export function InviteDialog({ open, onOpenChange, ...rest }: InviteDialogProps) {
  const invite = useInvitePeople(rest.companyId);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (invite.isPending) return;
        if (!next) invite.reset(); // the next opening starts without the old error
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogTitle className="font-heading text-xl font-semibold">Invite people</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          They get an email with a link to join {rest.companyName}. The link works for{' '}
          {INVITE_VALID_DAYS} days.
        </DialogDescription>
        {open && <InviteForm {...rest} invite={invite} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function InviteForm({
  companyName,
  members,
  invite,
  onDone,
}: Omit<InviteDialogProps, 'open' | 'onOpenChange' | 'companyId'> & {
  invite: ReturnType<typeof useInvitePeople>;
  onDone: () => void;
}) {
  /** Emails the server refused, with its reason; they stay in the box to fix. */
  const [refused, setRefused] = useState<{ email: string; reason: string }[]>([]);
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema(members)),
    defaultValues: { emails: '', role: 'APP_OWNER' },
  });
  const [emailsText, role] = useWatch({ control, name: ['emails', 'role'] });
  const count = splitEmails(emailsText ?? '').length;
  const roleInfo = INVITE_ROLES.find((r) => r.value === role) ?? INVITE_ROLES[0];

  const submit = ({ emails, role: chosen }: InviteValues) => {
    setRefused([]);
    const list = splitEmails(emails);
    invite.mutate(
      list.map((email) => ({ email, role: chosen })),
      {
        onSuccess: ({ sent, rejected }) => {
          if (sent.length > 0) {
            toast.success(
              sent.length === 1
                ? `Invite sent to ${sent[0]!.email}`
                : `Invites sent to ${sent.length} people`,
            );
          }
          if (rejected.length === 0) {
            onDone();
            return;
          }
          setRefused(rejected);
          setValue('emails', rejected.map((r) => r.email).join('\n'));
        },
      },
    );
  };

  const describedBy = ['invite-emails-hint', errors.emails && 'invite-emails-error']
    .filter(Boolean)
    .join(' ');

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="mt-5 grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="invite-emails">Emails</Label>
        <Textarea
          id="invite-emails"
          rows={4}
          placeholder={'priya@acme.example, rohan@acme.example'}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={errors.emails ? true : undefined}
          aria-describedby={describedBy}
          {...register('emails')}
        />
        <p id="invite-emails-hint" className="text-xs text-muted-foreground" aria-live="polite">
          Separate emails with a comma or a new line.
          {count > 0 && ` ${count} ${count === 1 ? 'person' : 'people'} so far.`}
        </p>
        {errors.emails && (
          <p id="invite-emails-error" className="text-sm font-medium text-danger">
            {errors.emails.message}
          </p>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="invite-role">Role</Label>
        <NativeSelect id="invite-role" aria-describedby="invite-role-hint" {...register('role')}>
          {INVITE_ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </NativeSelect>
        <p id="invite-role-hint" className="text-xs text-muted-foreground">
          {roleInfo.description} You can change it later.
        </p>
      </div>

      {refused.length > 0 && (
        <div
          role="alert"
          className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm"
        >
          <p className="font-semibold text-danger">
            {refused.length === 1 ? "This invite wasn't sent:" : "These invites weren't sent:"}
          </p>
          <ul className="mt-1 list-disc pl-5 text-danger">
            {refused.map((r) => (
              <li key={r.email}>
                {r.email}: {r.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {invite.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {settingsErrorText(invite.error, "We couldn't send the invites. Try again.")}
        </p>
      )}

      <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={invite.isPending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={invite.isPending}>
          {invite.isPending ? 'Sending…' : count > 1 ? `Send ${count} invites` : 'Send invite'}
        </Button>
      </div>
      <p className="sr-only" aria-live="polite">
        {count > 0 ? `${count} will join ${companyName} as ${roleInfo.label}` : ''}
      </p>
    </form>
  );
}
