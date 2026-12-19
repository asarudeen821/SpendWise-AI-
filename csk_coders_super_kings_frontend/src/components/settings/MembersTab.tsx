import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import type { Role } from '@/api/auth';
import type { Member, MemberRole } from '@/api/settings';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { UserAvatar } from '@/components/common/UserAvatar';
import { ConfirmDialog } from '@/components/profile/ConfirmDialog';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  settingsErrorText,
  useChangeRole,
  useMembers,
  useRemoveMember,
  useResendInvite,
} from '@/hooks/useCompanySettings';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { formatDate } from '@/lib/formatDate';
import { formatRelative } from '@/lib/formatRelative';
import {
  canEditSettings,
  formatDateTime,
  INVITE_VALID_DAYS,
  isInviteExpired,
  MEMBER_ROLE_LABEL,
  memberAccess,
  type MemberAccess,
} from '@/lib/settings';
import { InviteDialog } from './InviteDialog';

interface MembersTabProps {
  companyId: string;
  companyName: string;
  viewerRole: Role;
}

const displayName = (m: Member) => m.name ?? m.email;

/** Who is in the company, their role, and invites still waiting. */
export function MembersTab({ companyId, companyName, viewerRole }: MembersTabProps) {
  const members = useMembers(companyId);
  const changeRole = useChangeRole(companyId);
  const remove = useRemoveMember(companyId);
  const resend = useResendInvite(companyId);
  const desktop = useIsDesktop();
  const [inviting, setInviting] = useState(false);
  // Kept after closing, so the dialog's words don't change while it fades out
  const [removing, setRemoving] = useState<Member | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const canInvite = canEditSettings(viewerRole);

  const list = members.data ?? [];
  const active = list.filter((m) => m.status === 'ACTIVE').length;
  const waiting = list.length - active;

  const onRole = (member: Member, role: MemberRole) => {
    const before = member.role;
    if (role === before) return;
    changeRole.mutate(
      { member, role },
      {
        onSuccess: (saved) =>
          toast.success(`${displayName(saved)} is now ${MEMBER_ROLE_LABEL[saved.role]}`, {
            action: {
              label: 'Undo',
              onClick: () =>
                changeRole.mutate(
                  { member: saved, role: before },
                  {
                    onSuccess: (back) =>
                      toast.success(
                        `${displayName(back)} is ${MEMBER_ROLE_LABEL[back.role]} again`,
                      ),
                    onError: (error) =>
                      toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
                  },
                ),
            },
          }),
        onError: (error) =>
          toast.error(settingsErrorText(error, "We couldn't change the role. Try again.")),
      },
    );
  };

  const onResend = (member: Member) =>
    resend.mutate(member, {
      onSuccess: () => toast.success(`Invite sent again to ${member.email}`),
      onError: (error) =>
        toast.error(settingsErrorText(error, "We couldn't resend the invite. Try again.")),
    });

  const confirmRemove = () => {
    if (!removing) return;
    const member = removing;
    remove.mutate(member, {
      onSuccess: () => {
        setConfirmOpen(false);
        toast.success(
          member.status === 'INVITED'
            ? `Invite for ${member.email} cancelled`
            : `${displayName(member)} removed from ${companyName}`,
        );
      },
      onError: (error) => {
        setConfirmOpen(false);
        toast.error(settingsErrorText(error, "We couldn't remove them. Try again."));
      },
    });
  };

  const rowProps = (m: Member): RowProps => ({
    member: m,
    access: memberAccess(viewerRole, m, list),
    rolePending: changeRole.isPending && changeRole.variables?.member.id === m.id,
    resendPending: resend.isPending && resend.variables?.id === m.id,
    onRole: (role) => onRole(m, role),
    onResend: () => onResend(m),
    onRemove: () => {
      setRemoving(m);
      setConfirmOpen(true);
    },
  });

  return (
    <SettingsSection
      title="Members"
      description={
        members.data
          ? `${active} ${active === 1 ? 'person' : 'people'}${waiting ? ` · ${waiting} ${waiting === 1 ? 'invite' : 'invites'} waiting` : ''}`
          : 'Everyone who can open this company, and what they can do.'
      }
      actions={
        canInvite ? (
          <Button type="button" onClick={() => setInviting(true)} disabled={!members.data}>
            <UserPlus aria-hidden="true" />
            Invite people
          </Button>
        ) : undefined
      }
    >
      {members.isPending ? (
        <MembersSkeleton />
      ) : !members.data ? (
        <InlineError
          message="We couldn't load the members."
          onRetry={() => void members.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          title="No one here yet"
          body="Invite the people who buy, approve or pay for software."
          action={
            canInvite ? (
              <Button type="button" onClick={() => setInviting(true)}>
                Invite people
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {members.isError && (
            <InlineError
              className="mb-4"
              message="We couldn't refresh the list."
              onRetry={() => void members.refetch()}
            />
          )}
          {desktop ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Members of {companyName}</caption>
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Name
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Email
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Role
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Last active
                    </th>
                    <th scope="col" className="py-2 font-semibold">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((m) => (
                    <MemberRow key={m.id} {...rowProps(m)} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="grid gap-3" aria-label={`Members of ${companyName}`}>
              {list.map((m) => (
                <MemberCard key={m.id} {...rowProps(m)} />
              ))}
            </ul>
          )}
        </>
      )}

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        companyId={companyId}
        companyName={companyName}
        members={list}
      />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={
          removing?.status === 'INVITED'
            ? `Cancel the invite for ${removing.email}?`
            : `Remove ${removing ? displayName(removing) : ''}?`
        }
        description={
          removing?.status === 'INVITED'
            ? 'The link in their email stops working. You can invite them again later.'
            : `They lose access to ${companyName} straight away. What they did stays in the audit log, and you can invite them again later.`
        }
        confirmLabel={removing?.status === 'INVITED' ? 'Cancel invite' : 'Remove'}
        busyLabel="Removing…"
        busy={remove.isPending}
        danger
        onConfirm={confirmRemove}
      />
    </SettingsSection>
  );
}

interface RowProps {
  member: Member;
  access: MemberAccess;
  rolePending: boolean;
  resendPending: boolean;
  onRole: (role: MemberRole) => void;
  onResend: () => void;
  onRemove: () => void;
}

function NameCell({ member }: { member: Member }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <UserAvatar name={member.name ?? member.email} size="sm" />
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {member.name ?? <span className="text-muted-foreground">Not joined yet</span>}
          {member.isYou && (
            <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              You
            </span>
          )}
        </p>
        {member.status === 'INVITED' &&
          (isInviteExpired(member) ? (
            <p className="text-xs font-semibold text-danger">Invite expired. Resend it.</p>
          ) : (
            <p className="text-xs font-semibold text-warning">Invite waiting</p>
          ))}
      </div>
    </div>
  );
}

function RoleCell({ member, access, rolePending, onRole }: RowProps) {
  if (access.kind === 'locked') {
    return <span className="font-medium">{MEMBER_ROLE_LABEL[member.role]}</span>;
  }
  return (
    <NativeSelect
      aria-label={`Role for ${displayName(member)}`}
      value={member.role}
      disabled={rolePending}
      aria-busy={rolePending || undefined}
      onChange={(e) => onRole(e.target.value as MemberRole)}
      className="h-10 min-w-[150px]"
    >
      {access.roles.map((r) => (
        <option key={r} value={r}>
          {MEMBER_ROLE_LABEL[r]}
        </option>
      ))}
    </NativeSelect>
  );
}

function LastActive({ member }: { member: Member }) {
  if (member.status === 'INVITED') {
    if (isInviteExpired(member)) {
      return (
        <span className="text-danger" title={`Invite links work for ${INVITE_VALID_DAYS} days`}>
          Expired · sent {formatDate(member.invitedAt!)}
        </span>
      );
    }
    return (
      <span className="text-muted-foreground">
        {member.invitedAt ? `Invited ${formatDate(member.invitedAt)}` : 'Invited'}
      </span>
    );
  }
  if (!member.lastActiveAt) return <span className="text-muted-foreground">Never signed in</span>;
  return (
    <time dateTime={member.lastActiveAt} title={formatDateTime(member.lastActiveAt)}>
      {formatRelative(member.lastActiveAt)}
    </time>
  );
}

function Actions({ member, access, resendPending, onResend, onRemove }: RowProps) {
  if (access.kind === 'locked') {
    return <span className="text-xs text-muted-foreground">{access.reason}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2 md:justify-end">
      {member.status === 'INVITED' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onResend}
          disabled={resendPending}
          aria-label={`Resend invite to ${member.email}`}
        >
          {resendPending ? 'Sending…' : 'Resend invite'}
        </Button>
      )}
      <Button
        type="button"
        variant="danger-outline"
        size="sm"
        onClick={onRemove}
        aria-label={
          member.status === 'INVITED'
            ? `Remove the invite for ${member.email}`
            : `Remove ${displayName(member)}`
        }
      >
        Remove
      </Button>
    </div>
  );
}

function MemberRow(props: RowProps) {
  const { member } = props;
  return (
    <tr className="border-b border-border last:border-0">
      <td className="max-w-[220px] py-3 pr-3">
        <NameCell member={member} />
      </td>
      <td className="max-w-[220px] truncate py-3 pr-3 text-muted-foreground">{member.email}</td>
      <td className="py-3 pr-3">
        <RoleCell {...props} />
      </td>
      <td className="whitespace-nowrap py-3 pr-3">
        <LastActive member={member} />
      </td>
      <td className="max-w-[220px] py-3 text-right">
        <Actions {...props} />
      </td>
    </tr>
  );
}

function MemberCard(props: RowProps) {
  const { member } = props;
  return (
    <li className="grid gap-3 rounded-card border border-border p-4">
      <NameCell member={member} />
      <dl className="grid gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="min-w-0 truncate">{member.email}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Role</dt>
          <dd>
            <RoleCell {...props} />
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Last active</dt>
          <dd>
            <LastActive member={member} />
          </dd>
        </div>
      </dl>
      <Actions {...props} />
    </li>
  );
}

function MembersSkeleton() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="ml-auto h-10 w-32" />
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading members
      </span>
    </div>
  );
}
