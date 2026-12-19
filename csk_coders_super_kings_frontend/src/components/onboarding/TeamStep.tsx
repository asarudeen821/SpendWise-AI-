import { useEffect, useMemo, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { sendInvites } from '@/api/invites';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  makeTeamSchema,
  type TeamStepInput,
  type TeamStepValues,
} from '@/lib/validation/onboarding';
import { InviteRows } from './InviteRows';
import { RoleCards } from './RoleCards';
import { errorText } from './helpers';
import { StepFooter } from './StepFooter';
import { StepHeader } from './StepHeader';

export type TeamDraft = TeamStepInput['invites'];

/** Board's starting rows: roles preset, emails left for the user. */
const STARTING_INVITES: TeamDraft = [
  { email: '', role: 'FINANCE' },
  { email: '', role: 'PROCUREMENT' },
  { email: '', role: 'APP_OWNER' },
];

interface TeamStepProps {
  companySlug: string;
  ownEmail: string | null;
  draft: TeamDraft | null;
  onDraftChange: (draft: TeamDraft | null) => void;
  onBack: () => void;
  onSkip: () => void;
  onDone: () => void;
}

/** Step 3 · "Invite the people who approve changes". */
export function TeamStep({
  companySlug,
  ownEmail,
  draft,
  onDraftChange,
  onBack,
  onSkip,
  onDone,
}: TeamStepProps) {
  const schema = useMemo(() => makeTeamSchema(ownEmail), [ownEmail]);
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors },
  } = useForm<TeamStepInput, unknown, TeamStepValues>({
    resolver: zodResolver(schema),
    defaultValues: { invites: draft ?? STARTING_INVITES },
  });
  const rows = useFieldArray({ control, name: 'invites' });

  // Back and Skip keep what was typed; a successful send clears it
  const sent = useRef(false);
  useEffect(
    () => () => {
      if (!sent.current) onDraftChange(getValues('invites'));
    },
    [getValues, onDraftChange],
  );

  const send = useMutation({
    mutationFn: (values: TeamStepValues) => sendInvites(values.invites),
    onSuccess: ({ sent: ok, rejected }) => {
      if (rejected.length > 0) {
        // Keep the rejected people in their rows, with the reason
        const typed = getValues('invites');
        rejected.forEach(({ email, reason }) => {
          const index = typed.findIndex((i) => i.email.trim().toLowerCase() === email);
          if (index >= 0) setError(`invites.${index}.email`, { message: reason });
        });
        if (ok.length > 0) {
          toast.success(`Invites sent to ${ok.length} ${ok.length === 1 ? 'person' : 'people'}`);
          const sentEmails = new Set(ok.map((i) => i.email));
          typed.forEach((invite, index) => {
            if (sentEmails.has(invite.email.trim().toLowerCase())) {
              rows.update(index, { ...invite, email: '' });
            }
          });
        }
        return;
      }
      sent.current = true;
      onDraftChange(null);
      toast.success(`Invites sent to ${ok.length} ${ok.length === 1 ? 'person' : 'people'}`);
      onDone();
    },
  });

  return (
    <form noValidate onSubmit={handleSubmit((values) => send.mutate(values))}>
      <StepHeader
        step={3}
        title="Invite the people who approve changes"
        subtitle="Savings need a yes from app owners, finance and procurement. Invite them now or later."
        documentTitle="Invite your team"
      />

      <div className="mt-8 grid gap-6">
        <Card className="p-5 sm:p-6">
          <InviteRows rows={rows} register={register} errors={errors} companySlug={companySlug} />
        </Card>
        <RoleCards />
      </div>

      <FormError className="mt-6">
        {send.isError ? errorText(send.error, "We couldn't send the invites. Try again.") : null}
      </FormError>

      <StepFooter onBack={onBack} onSkip={onSkip} disabled={send.isPending}>
        <Button type="submit" disabled={send.isPending} className="w-full sm:w-auto">
          {send.isPending ? 'Sending…' : 'Send invites and continue'}
        </Button>
      </StepFooter>
    </form>
  );
}
