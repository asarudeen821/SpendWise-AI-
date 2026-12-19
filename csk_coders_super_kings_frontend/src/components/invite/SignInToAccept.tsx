import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { loginPath } from '@/lib/paths';

/** Signed out, but the invited email already has an account: sign in, then come back here to join. */
export function SignInToAccept({ email, returnTo }: { email: string; returnTo: string }) {
  return (
    <div className="grid gap-3 text-center">
      <p className="text-sm text-muted-foreground">
        You already have a SpendWise account as{' '}
        <span className="font-medium text-foreground">{email}</span>.
      </p>
      <Button asChild className="h-11 w-full">
        <Link to={loginPath(returnTo)}>Sign in to accept</Link>
      </Button>
    </div>
  );
}
