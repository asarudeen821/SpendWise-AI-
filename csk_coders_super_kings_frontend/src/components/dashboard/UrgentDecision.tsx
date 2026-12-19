import { motion } from 'framer-motion';
import { AlarmClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Role } from '@/api/auth';
import type { NextStep, NextStepTag } from '@/api/dashboard';
import { StarBorder } from '@/components/design/StarBorder';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';
import { canApprove } from '@/lib/roles';
import { useRise } from './dashMotion';

const DUE: Partial<Record<NextStepTag, string>> = {
  due_today: 'Due today',
  due_tomorrow: 'Due tomorrow',
  due_soon: 'Due soon',
};

/**
 * Shows the first due next step this person may act on. Uses the shared dashMotion.ts
 * helpers for presentation; renders nothing when no permitted decision is due.
 */
export function UrgentDecision({
  steps,
  slug,
  role,
}: {
  steps: NextStep[] | undefined;
  slug: string;
  role: Role;
}) {
  const rise = useRise();
  const step = steps?.find((s) => DUE[s.tag] && (s.needs === 'view' || canApprove(role)));
  if (!step) return null;

  return (
    <motion.section
      aria-label="Most urgent decision"
      className="sw-urgent sw-urgent-glass sw-rise"
      {...rise(0)}
    >
      {/* Decoration: a pulsing alarm, so the one urgent decision stands out */}
      <span aria-hidden="true" className="sw-urgent-icon">
        <AlarmClock className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <span className="sw-pill red">{DUE[step.tag]}</span>
        <h2>{step.text}</h2>
      </div>
      <StarBorder>
        <Button asChild>
          <Link to={paths.companyPage(slug, step.page)}>Decide now</Link>
        </Button>
      </StarBorder>
    </motion.section>
  );
}
