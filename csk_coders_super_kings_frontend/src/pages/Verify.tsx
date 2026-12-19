import { Lock } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { AuthShell } from '@/components/auth/AuthShell';
import { VerifyForm } from '@/components/auth/VerifyForm';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { paths } from '@/lib/paths';
import { readPendingChallenge } from '@/lib/pendingChallenge';

/** /verify?c=<challengeId>: the 2-step check after Sign in. */
export default function Verify() {
  useDocumentTitle('Quick security check');
  const [searchParams] = useSearchParams();
  const challengeId = searchParams.get('c');

  if (!challengeId) return <Navigate to={paths.login} replace />;

  const pending = readPendingChallenge(challengeId);
  const next = searchParams.get('next') ?? pending?.next ?? null;
  const email = pending?.email ?? null;

  return (
    <AuthShell>
      <span
        aria-hidden="true"
        className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"
      >
        <Lock className="size-5" />
      </span>
      <h1 className="mt-5 font-heading text-[26px] font-semibold leading-tight">
        Quick security check
      </h1>
      <VerifyForm challengeId={challengeId} email={email} next={next} />
    </AuthShell>
  );
}
