import { cn } from '@/lib/utils';

interface LogoProps {
  /** 'light' for dark backgrounds (brand panel), 'dark' for light ones. */
  tone?: 'light' | 'dark';
  className?: string;
}

export function Logo({ tone = 'dark', className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'grid size-8 place-items-center rounded-lg font-heading text-lg font-bold',
          tone === 'light' ? 'bg-white text-primary' : 'bg-primary text-white',
        )}
      >
        S
      </span>
      <span
        className={cn(
          'font-heading text-lg font-bold',
          tone === 'light' ? 'text-white' : 'text-foreground',
        )}
      >
        SpendWise AI
      </span>
    </span>
  );
}
