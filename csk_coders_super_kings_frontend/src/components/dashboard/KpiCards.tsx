import { ArrowRight, HelpCircle } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { DashboardSummary } from '@/api/dashboard';
import { CountUp } from '@/components/design/CountUp';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { DASH_BACK, DASH_EASE, DASH_IN_OUT } from './dashMotion';

function HelpTip({ label, children }: { label: string; children: string }) {
  // Controlled so a tap opens it on touch screens too
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        type="button"
        aria-label={`What does ${label} mean?`}
        onClick={() => setOpen((v) => !v)}
        className="relative z-20 rounded-full text-[var(--cb-tile-muted)] hover:text-[var(--cb-tile-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <HelpCircle className="size-3.5" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{children}</TooltipContent>
    </Tooltip>
  );
}

/** Corbel MiniBars: 3 vertical pill bars rising from the bottom. */
function MiniBars({ values, delay }: { values: number[]; delay: number }) {
  const reduce = useReducedMotion();
  const max = Math.max(...values, 1);
  return (
    <span className="flex h-[42px] items-stretch gap-[5px]">
      {values.map((v, i) => {
        const yPct = `${(1 - Math.min(1, (v * 0.92) / max)) * 100}%`;
        return (
          <span
            key={i}
            className="relative w-[13px] overflow-hidden rounded-[5px] bg-[var(--cb-tile-well)]"
          >
            <motion.span
              className="absolute inset-0 rounded-[5px]"
              style={{
                background: i === values.length - 1 ? 'var(--cb-tile-c1)' : 'var(--cb-tile-c2)',
              }}
              initial={reduce ? false : { y: '100%' }}
              animate={{ y: yPct }}
              transition={{ duration: reduce ? 0 : 0.7, ease: DASH_EASE, delay: delay + i * 0.06 }}
            />
          </span>
        );
      })}
    </span>
  );
}

/** Corbel MiniRing: animated circular gauge with centered percentage. */
function MiniRing({ share, delay }: { share: number; delay: number }) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, share));
  return (
    <span className="relative h-[46px] w-[46px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-tile-well)" />
        <motion.circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--cb-tile-c1)"
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: clamped }}
          transition={{ duration: reduce ? 0 : 0.8, ease: DASH_IN_OUT, delay }}
        />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-[11px] font-semibold">
        {Math.round(clamped * 100)}%
      </b>
    </span>
  );
}

/** Corbel Spark: animated SVG sparkline path with gradient fill and popping end dot. */
function Spark({ values, delay }: { values: number[]; delay: number }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const pts = values.length >= 2 ? values : [10, 25, 45, 70, 88];
  const lo = Math.min(...pts) * 0.85;
  const hi = Math.max(...pts, lo + 1);
  const xy = pts.map(
    (v, i) => [4 + i * (76 / (pts.length - 1)), 34 - ((v - lo) / (hi - lo)) * 28] as const,
  );
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const end = xy[xy.length - 1] ?? [80, 12];
  return (
    <svg viewBox="0 0 84 40" className="h-10 w-[84px] overflow-visible">
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--cb-tile-c1)', stopOpacity: 0.25 }} />
          <stop offset="1" style={{ stopColor: 'var(--cb-tile-c1)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path
        d={`${line} L80 40 L4 40 Z`}
        fill={`url(#${id}g)`}
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.4, delay: delay + 0.3 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--cb-tile-c1)"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduce ? 0 : 0.8, ease: DASH_IN_OUT, delay }}
      />
      <motion.circle
        cx={end[0]}
        cy={end[1]}
        r={3.2}
        fill="#fff"
        stroke="var(--cb-tile-c1)"
        strokeWidth={2.2}
        initial={reduce ? false : { scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: reduce ? 0 : 0.3, ease: DASH_BACK, delay: delay + 0.7 }}
      />
    </svg>
  );
}

/** Corbel Equaliser: thin vertical pill bars animating up in sequence. */
function Equaliser({ values, delay }: { values: number[]; delay: number }) {
  const reduce = useReducedMotion();
  return (
    <span className="flex h-[42px] items-stretch gap-[3px]">
      {values.map((v, i) => {
        const yPct = `${(1 - Math.min(1, v)) * 100}%`;
        return (
          <span
            key={i}
            className="relative w-[5px] overflow-hidden rounded-[3px] bg-[var(--cb-tile-well)]"
          >
            <motion.span
              className="absolute inset-0 rounded-[3px]"
              style={{
                background: i === values.length - 1 ? 'var(--cb-tile-c1)' : 'var(--cb-tile-c2)',
              }}
              initial={reduce ? false : { y: '100%' }}
              animate={{ y: yPct }}
              transition={{ duration: reduce ? 0 : 0.6, ease: DASH_EASE, delay: delay + i * 0.03 }}
            />
          </span>
        );
      })}
    </span>
  );
}

interface Kpi {
  label: string;
  help: string;
  count: number;
  format: (n: number) => string;
  sub: string;
  page: string;
  cta: string;
  tone: 'sky' | 'mint' | 'lemon' | 'coral';
  visual: ReactNode;
}

function buildKpis({
  kpis,
  savingsStages,
}: Pick<DashboardSummary, 'kpis' | 'savingsStages'>): Kpi[] {
  const n = (value: number) => value.toLocaleString('en-IN');
  const inUse = kpis.seatsTotal ? Math.round((kpis.seatsInUse / kpis.seatsTotal) * 100) : 0;
  const spend = Math.max(kpis.yearlySpend, 1);
  const savingsRatio = Math.min(1, kpis.savingsFound / spend);
  const stageTrend = [
    Math.max(1, savingsStages.realised.amount),
    Math.max(1, savingsStages.avoided.amount),
    Math.max(1, savingsStages.approved.amount),
    Math.max(1, savingsStages.identified.amount),
  ];
  const eqBars = [
    0.38,
    0.52,
    0.46,
    0.68,
    0.6,
    0.82,
    0.72,
    Math.min(1, 0.45 + kpis.renewingSoon * 0.07),
  ];

  return [
    {
      label: 'Yearly software spend',
      help: 'What you pay in a year across every subscription, in rupees.',
      count: kpis.yearlySpend,
      format: formatINR,
      sub: `${n(kpis.apps)} apps · ${n(kpis.vendors)} vendors`,
      page: 'subscriptions',
      cta: 'See subscriptions',
      tone: 'sky',
      visual: <MiniBars values={[0.62, 1 - savingsRatio * 0.5, 1]} delay={0.35} />,
    },
    {
      label: 'Seats in use',
      help: 'Seats someone has opened in the last 90 days, out of all the seats you pay for.',
      count: inUse,
      format: (v) => `${v}%`,
      sub: `${n(kpis.seatsInUse)} of ${n(kpis.seatsTotal)} seats`,
      page: 'licences',
      cta: 'See licences',
      tone: 'mint',
      visual: <MiniRing share={inUse / 100} delay={0.35} />,
    },
    {
      label: 'Savings found',
      help: 'What you could save each year if you act on every savings idea.',
      count: kpis.savingsFound,
      format: formatINR,
      sub: `${kpis.savingsPercent}% of spend`,
      page: 'savings-ideas',
      cta: 'See savings ideas',
      tone: 'lemon',
      visual: <Spark values={stageTrend} delay={0.35} />,
    },
    {
      label: 'Renewing soon',
      help: 'Subscriptions that renew in the next 60 days.',
      count: kpis.renewingSoon,
      format: String,
      sub: `${kpis.needDecisionThisWeek} need a decision this week`,
      page: 'renewals',
      cta: 'See renewals',
      tone: 'coral',
      visual: <Equaliser values={eqBars} delay={0.35} />,
    },
  ];
}

/** Four Corbel-styled pastel KPI tiles. The whole card opens the page behind the number; the "?" explains it. */
export function KpiCards({ summary, slug }: { summary: DashboardSummary; slug: string }) {
  const reduce = useReducedMotion();
  return (
    <ul className="grid grid-cols-1 gap-3.5 min-[480px]:grid-cols-2 lg:grid-cols-4">
      {buildKpis(summary).map((kpi, index) => (
        <motion.li
          key={kpi.label}
          initial={reduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.6, ease: DASH_BACK, delay: 0.16 + index * 0.07 }}
          whileHover={
            reduce ? undefined : { y: -2, transition: { duration: 0.2, ease: DASH_BACK } }
          }
        >
          <article
            className={cn(
              'sw-kpi-tile grid h-full gap-3 px-5 pb-4 pt-[18px]',
              `sw-kpi-tile--${kpi.tone}`,
            )}
          >
            <h2 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--cb-tile-muted)]">
              {kpi.label}
              <HelpTip label={kpi.label}>{kpi.help}</HelpTip>
            </h2>
            <div className="flex items-end justify-between gap-3">
              <div className="grid min-w-0 gap-1.5">
                <Link
                  to={paths.companyPage(slug, kpi.page)}
                  className="block rounded-sm font-heading text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] after:absolute after:inset-0 after:rounded-[22px] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  <CountUp value={kpi.count} format={kpi.format} />
                </Link>
                <p className="text-[12.5px] font-medium text-[var(--cb-tile-muted)]">{kpi.sub}</p>
              </div>
              <div
                className="flex h-11 w-[84px] flex-none items-end justify-end max-sm:hidden"
                aria-hidden="true"
              >
                {kpi.visual}
              </div>
            </div>
            <div
              aria-hidden="true"
              className="flex items-center justify-between border-t border-dashed border-[var(--cb-tile-line)] pt-2.5 text-[12px] font-semibold text-[var(--cb-tile-muted)]"
            >
              <span className="underline decoration-[var(--cb-tile-line)] underline-offset-[3px]">
                {kpi.cta}
              </span>
              <ArrowRight className="size-3.5 opacity-75" />
            </div>
          </article>
        </motion.li>
      ))}
    </ul>
  );
}
