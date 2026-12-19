import { Link } from 'react-router-dom';
import { PlaceholderScreen } from '@/components/common/PlaceholderScreen';
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import { Button } from '@/components/ui/button';
import { useSession } from '@/hooks/useSession';
import { useSignOut } from '@/hooks/useSignOut';
import { paths } from '@/lib/paths';

/** Owners and admins set the company up; everyone else waits for them. */
const CAN_SET_UP = new Set(['OWNER', 'ADMIN']);

/**
 * /onboarding: the 4-step setup after Sign up. Works on the current company, or the
 * only (or first) one the user belongs to.
 */
export default function Onboarding() {
  const { memberships, companyId } = useSession();
  const signOut = useSignOut();
  const company = memberships.find((m) => m.companyId === companyId) ?? memberships[0];

  if (!company) {
    return (
      <PlaceholderScreen
        title="You're not part of a company yet"
        action={
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild>
              <Link to={paths.newCompany}>Add a new company</Link>
            </Button>
            <Button variant="outline" onClick={signOut}>
              Sign out
            </Button>
          </div>
        }
      >
        Add your company to start finding savings, or ask a colleague to invite you to theirs.
      </PlaceholderScreen>
    );
  }

  if (!CAN_SET_UP.has(company.role)) {
    return (
      <PlaceholderScreen
        title={`${company.name} is still being set up`}
        action={
          <Button asChild>
            <Link to={paths.overview(company.slug)}>Go to overview</Link>
          </Button>
        }
      >
        Your admin will let you know when it's ready.
      </PlaceholderScreen>
    );
  }

  // key: switching company starts that company's setup afresh
  return <OnboardingWizard key={company.companyId} company={company} />;
}
