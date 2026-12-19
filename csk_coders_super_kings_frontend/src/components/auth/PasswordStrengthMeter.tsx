import { cn } from '@/lib/utils';
import { passwordStrength, type StrengthLevel } from '@/lib/validation/resetPassword';

const BAR_TONE: Record<StrengthLevel, string> = {
  0: 'bg-danger',
  1: 'bg-danger',
  2: 'bg-warning',
  3: 'bg-success',
  4: 'bg-success',
};

/** Four-segment strength bar. The word beside it is what is read out. */
export function PasswordStrengthMeter({ password, id }: { password: string; id: string }) {
  const { level, label } = passwordStrength(password);
  if (!password) return <div id={id} />;

  return (
    <div id={id} className="grid gap-1.5">
      <div className="flex gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <span
            key={n}
            className={cn(
              'h-1 flex-1 rounded-full',
              n <= Math.max(level, 1) ? BAR_TONE[level] : 'bg-border',
            )}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        Password strength: <span className="font-semibold text-foreground">{label}</span>
      </p>
    </div>
  );
}
