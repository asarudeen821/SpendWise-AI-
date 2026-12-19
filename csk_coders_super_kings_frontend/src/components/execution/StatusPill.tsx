import type { TaskStatus } from '@/api/execution';
import { cn } from '@/lib/utils';
import { STATUS_LABEL, STATUS_TONE } from './labels';

export function StatusPill({ status, className }: { status: TaskStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
        STATUS_TONE[status],
        className,
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
