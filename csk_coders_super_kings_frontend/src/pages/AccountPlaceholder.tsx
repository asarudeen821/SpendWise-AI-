import { Link } from 'react-router-dom';
import { PlaceholderScreen } from '@/components/common/PlaceholderScreen';
import { Button } from '@/components/ui/button';
import { useSession } from '@/hooks/useSession';
import { getLastCompanySlug } from '@/lib/session';
import { homePath } from '@/lib/postLoginPath';

/** /profile and /help: linked from the avatar menu, built as their own screens later. */
export default function AccountPlaceholder({ title }: { title: string }) {
  const { memberships } = useSession();
  return (
    <PlaceholderScreen
      title={title}
      action={
        <Button asChild variant="outline">
          <Link to={homePath(memberships, getLastCompanySlug())}>Back to SpendWise</Link>
        </Button>
      }
    >
      This page is built next.
    </PlaceholderScreen>
  );
}
