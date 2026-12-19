import type { PasswordCheck, PasswordLevel } from '@/lib/passwordStrength';
import { cn } from '@/lib/utils';

const LEVELS: Record<PasswordLevel, { width: string; bar: string; text: string; label: string }> = {
  empty: { width: '0%', bar: 'bg-border', text: '', label: '' },
  weak: { width: '33%', bar: 'bg-danger', text: 'text-danger', label: 'Weak' },
  okay: { width: '66%', bar: 'bg-warning', text: 'text-warning', label: 'Okay' },
  strong: { width: '100%', bar: 'bg-success', text: 'text-success', label: 'Strong' },
};

interface PasswordStrengthProps {
  check: PasswordCheck;
  /** id for aria-describedby on the password field. */
  id: string;
}

/** Thin bar under the password (design board), plus words so it isn't colour alone. */
export function PasswordStrength({ check, id }: PasswordStrengthProps) {
  const level = LEVELS[check.level];

  return (
    <div className="grid gap-1.5">
      <div className="h-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
        <div
          className={cn(
            'h-full rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none',
            level.bar,
          )}
          style={{ width: level.width }}
        />
      </div>
      <p id={id} aria-live="polite" className="min-h-4 text-xs text-muted-foreground">
        {level.label && (
          <>
            Strength: <span className={cn('font-semibold', level.text)}>{level.label}</span>
            {check.missing.length > 0 && ` · ${check.missing.join(', ')}`}
          </>
        )}
      </p>
    </div>
  );
}
