import { Link } from 'react-router-dom';
import { PlaceholderScreen } from '@/components/common/PlaceholderScreen';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';

/**
 * /companies/new: add another company while signed in. Will reuse the company step of
 * Sign up once the backend has an endpoint for it.
 */
export default function AddCompany() {
  return (
    <PlaceholderScreen
      title="Add a new company"
      action={
        <Button asChild variant="outline">
          <Link to={paths.companies}>Back to your companies</Link>
        </Button>
      }
    >
      Adding another company to your account is built next. For now, ask SpendWise to add it for
      you.
    </PlaceholderScreen>
  );
}
