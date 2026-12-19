import { Clock, Link2Off, MailX, UserX, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';

export type InviteProblemKind =
  | { kind: 'notFound' }
  | { kind: 'expired'; inviterName: string }
  | { kind: 'used' }
  | { kind: 'wrongAccount'; email: string }
  | { kind: 'rateLimited' };

interface InviteProblemProps {
  problem: InviteProblemKind;
  onSignOut?: () => void;
  signingOut?: boolean;
}

/** The invite can't be used as it stands: say why, in one line, with the one next step. */
export function InviteProblem({ problem, onSignOut, signingOut = false }: InviteProblemProps) {
  switch (problem.kind) {
    case 'notFound':
      return (
        <Problem icon={<Link2Off />} title="This link doesn't work">
          Check that you opened the whole link from the email, or ask for a new invitation.
        </Problem>
      );
    case 'expired':
      return (
        <Problem icon={<Clock />} title="This invitation has expired.">
          Ask {problem.inviterName} to send a new one.
        </Problem>
      );
    case 'used':
      return (
        <Problem
          icon={<CheckCircle2 />}
          title="This invitation was already used."
          action={
            <Button asChild className="h-11 w-full">
              <Link to={paths.login}>Sign in</Link>
            </Button>
          }
        />
      );
    case 'wrongAccount':
      return (
        <Problem
          icon={<UserX />}
          title={`This invite is for ${problem.email}.`}
          action={
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              disabled={signingOut}
              onClick={onSignOut}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          }
        >
          Sign out and use that account.
        </Problem>
      );
    case 'rateLimited':
      return (
        <Problem icon={<MailX />} title="Too many tries, wait a minute">
          Then open the link again.
        </Problem>
      );
  }
}

function Problem({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div role="alert" className="grid justify-items-center gap-3 text-center">
      <span
        aria-hidden="true"
        className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary [&_svg]:size-6"
      >
        {icon}
      </span>
      <h1 className="font-heading text-[22px] font-semibold leading-snug text-foreground">
        {title}
      </h1>
      {children ? <p className="text-sm text-muted-foreground">{children}</p> : null}
      {action ? <div className="mt-2 w-full">{action}</div> : null}
    </div>
  );
}
