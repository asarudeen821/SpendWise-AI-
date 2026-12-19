import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import type { WasteRow } from '@/api/dashboard';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { DASH_EASE, MotionCard, useRise } from './dashMotion';

/** "Where money is wasted": Corbel hatch-and-lens bars. A bar opens Savings ideas filtered to it. */
export function WasteBars({ rows, slug }: { rows: WasteRow[]; slug: string }) {
  const max = Math.max(...rows.map((r) => r.amount), 1);
  const rise = useRise();
  const reduce = useReducedMotion();
  return (
    <MotionCard
      className="sw-rise sw-waste p-5"
      role="region"
      aria-labelledby="waste-title"
      {...rise(7)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="waste-title" className="font-semibold">
          Where money is wasted
        </h2>
        <p className="text-xs text-muted-foreground">Click a bar to see those apps</p>
      </div>
      <ul className="mt-4 grid gap-2.5">
        {rows.map((row, index) => {
          const width = `${Math.max(4, Math.min(100, (row.amount / max) * 100))}%`;
          return (
            <li key={row.key}>
              <Link
                to={paths.companyPage(slug, `savings-ideas?waste=${row.key}`)}
                className="sw-waste-row group block rounded-[14px] py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-baseline justify-between gap-3 text-xs">
                  <span>
                    <span aria-hidden="true" className="sw-waste-rank">
                      {index + 1}
                    </span>
                    <span className="font-semibold">{row.label}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {row.count.toLocaleString('en-IN')} {row.unit}
                    </span>
                  </span>
                  <span className="font-semibold">{formatINR(row.amount)}</span>
                </span>
                <span className="sw-track sw-hatch relative mt-2 block h-3.5 overflow-hidden rounded-full">
                  <motion.span
                    className="sw-fill sw-lens relative block h-full rounded-full"
                    style={{ width }}
                    initial={reduce ? false : { width: '0%' }}
                    animate={{ width }}
                    transition={{
                      duration: reduce ? 0 : 0.7,
                      ease: DASH_EASE,
                      delay: reduce ? 0 : 0.15 + index * 0.06,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1/2 size-2 -translate-y-1/2 rounded-full bg-white/90 opacity-0 shadow-[0_0_0_3px_rgba(255,255,255,0.28)] transition-opacity duration-200 group-hover:opacity-100"
                    />
                  </motion.span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </MotionCard>
  );
}
