import { useId, type ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface ProfileSectionProps {
  title: string;
  description?: ReactNode;
  /** Buttons beside the title (wrap under it on phones). */
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** One card on Your profile, labelled by its heading. */
export function ProfileSection({
  title,
  description,
  actions,
  children,
  className,
}: ProfileSectionProps) {
  const headingId = useId();
  return (
    <Card className={cn('p-5 sm:p-6', className)}>
      <section aria-labelledby={headingId}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 id={headingId} className="font-heading text-lg font-semibold text-foreground">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
        </div>
        {children && <div className="mt-5">{children}</div>}
      </section>
    </Card>
  );
}
