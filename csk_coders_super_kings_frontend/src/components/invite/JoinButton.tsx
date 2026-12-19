import { ServerError } from '@/components/applications/ApplicationDialogs';
import { Button } from '@/components/ui/button';

interface JoinButtonProps {
  email: string;
  companyName: string;
  pending: boolean;
  error: unknown;
  onJoin: () => void;
}

/** Signed in as the invited email: one button. */
export function JoinButton({ email, companyName, pending, error, onJoin }: JoinButtonProps) {
  return (
    <div className="grid gap-3 text-center">
      <p className="text-sm text-muted-foreground">
        Signed in as <span className="font-medium text-foreground">{email}</span>
      </p>
      {Boolean(error) && (
        <ServerError error={error} fallback="We couldn't join you just now. Try again." />
      )}
      <Button type="button" className="h-11 w-full" disabled={pending} onClick={onJoin}>
        {pending ? 'Joining…' : `Join ${companyName}`}
      </Button>
    </div>
  );
}
