import { useState } from 'react';
import type { InvitePreview } from '@/api/inviteAccept';
import { companyInitials, INVITE_ROLE_LINE, inviteRoleLabel } from '@/lib/inviteRoles';

/** Company logo (or initials), "<inviter> invited you to join <company> on SpendWise as <Role>", and what the role does. */
export function InviteHeader({ invite }: { invite: InvitePreview }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const showLogo = Boolean(invite.logoUrl) && !logoFailed;

  return (
    <div className="grid justify-items-center gap-3 text-center">
      {showLogo ? (
        <img
          src={invite.logoUrl ?? undefined}
          alt={`${invite.companyName} logo`}
          className="size-14 rounded-[14px] border border-border bg-white object-contain p-1"
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <span
          aria-hidden="true"
          data-testid="company-initials"
          className="grid size-14 place-items-center rounded-[14px] bg-primary/10 font-heading text-xl font-semibold text-primary"
        >
          {companyInitials(invite.companyName)}
        </span>
      )}
      <h1 className="font-heading text-[22px] font-semibold leading-snug text-foreground">
        {invite.inviterName} invited you to join {invite.companyName} on SpendWise as{' '}
        {inviteRoleLabel(invite.role)}
      </h1>
      <p className="text-sm text-muted-foreground">{INVITE_ROLE_LINE[invite.role]}</p>
    </div>
  );
}
