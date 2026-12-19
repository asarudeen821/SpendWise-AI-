import type { ReactNode } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

interface PlaceholderScreenProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

/** Centred card for screens that exist as routes but are built later. */
export function PlaceholderScreen({ title, children, action }: PlaceholderScreenProps) {
  useDocumentTitle(title);
  return (
    <AuthShell className="max-w-[440px] sm:p-8">
      <h1 className="font-heading text-[26px] font-semibold leading-tight">{title}</h1>
      <div className="mt-2 text-muted-foreground">{children}</div>
      {action && <div className="mt-6">{action}</div>}
    </AuthShell>
  );
}
