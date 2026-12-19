import { AuthShell } from '@/components/auth/AuthShell';
import { ForgotPasswordFlow } from '@/components/auth/ForgotPasswordFlow';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

/** /forgot-password: request a link, check email, set a new password, done. */
export default function ForgotPassword() {
  useDocumentTitle('Reset your password');
  return (
    <AuthShell className="max-w-[550px]">
      <ForgotPasswordFlow />
    </AuthShell>
  );
}
