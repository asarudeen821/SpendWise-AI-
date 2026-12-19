import { Link } from 'react-router-dom';
import { PlaceholderScreen } from '@/components/common/PlaceholderScreen';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <PlaceholderScreen
      title="Page not found"
      action={
        <Button asChild>
          <Link to="/">Go to SpendWise</Link>
        </Button>
      }
    >
      The page you were looking for doesn't exist or has moved.
    </PlaceholderScreen>
  );
}
