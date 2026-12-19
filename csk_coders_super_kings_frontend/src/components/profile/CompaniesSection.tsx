import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { PROFILE_ERROR, type Profile, type ProfileCompany } from '@/api/profile';
import { Button } from '@/components/ui/button';
import { profileErrorText, useLeaveCompany } from '@/hooks/useProfile';
import { paths } from '@/lib/paths';
import { ROLE_LABEL } from '@/lib/roles';
import { ConfirmDialog } from './ConfirmDialog';
import { ProfileSection } from './ProfileSection';

const LAST_OWNER_TEXT = "You're the only owner. Make someone else an owner before you leave.";

function CompanyLogo({ company }: { company: ProfileCompany }) {
  return company.logoUrl ? (
    <img
      src={company.logoUrl}
      alt=""
      aria-hidden="true"
      className="size-10 shrink-0 rounded-control border border-border object-cover"
    />
  ) : (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-control bg-primary/10 text-sm font-semibold text-primary"
    >
      {company.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

/** Your companies: your role in each, and Leave (not offered when you are the last Owner). */
export function CompaniesSection({ profile }: { profile: Profile }) {
  const leave = useLeaveCompany();
  const [confirm, setConfirm] = useState<ProfileCompany | null>(null);

  const doLeave = () => {
    if (!confirm) return;
    const company = confirm;
    leave.mutate(company.companyId, {
      onSuccess: () => {
        setConfirm(null);
        toast.success(`You left ${company.name}`);
      },
      onError: (err) => {
        setConfirm(null);
        toast.error(
          err instanceof ApiError && err.code === PROFILE_ERROR.LAST_OWNER
            ? LAST_OWNER_TEXT
            : profileErrorText(err, `We couldn't remove you from ${company.name}. Try again.`),
        );
      },
    });
  };

  return (
    <ProfileSection
      title="Your companies"
      description="Your role is set by each company's owners and admins."
    >
      {profile.companies.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-control border border-dashed border-border p-6 text-center">
          <Building2 className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">You're not in any company yet.</p>
          <Button asChild>
            <Link to={paths.newCompany}>Add a company</Link>
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-control border border-border">
          {profile.companies.map((c) => (
            <li
              key={c.companyId}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <CompanyLogo company={c} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {c.name}
                    {c.status !== 'ACTIVE' && (
                      <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning">
                        Paused
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">{ROLE_LABEL[c.role] ?? c.role}</p>
                </div>
              </div>
              {c.isLastOwner ? (
                <p className="text-xs text-muted-foreground sm:max-w-[260px] sm:text-right">
                  {LAST_OWNER_TEXT}
                </p>
              ) : (
                <Button
                  type="button"
                  variant="danger-outline"
                  size="sm"
                  onClick={() => setConfirm(c)}
                  aria-label={`Leave ${c.name}`}
                >
                  Leave
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Leave ${confirm?.name ?? 'company'}?`}
        description="You lose access straight away. An owner or admin can invite you back."
        confirmLabel="Leave company"
        busyLabel="Leaving…"
        busy={leave.isPending}
        danger
        onConfirm={doLeave}
      />
    </ProfileSection>
  );
}
