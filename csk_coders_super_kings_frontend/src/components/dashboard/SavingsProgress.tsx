import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DashboardSummary } from '@/api/dashboard';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { GrowBar } from './DashBars';
import { DASH_IN_OUT, MotionCard, useRise } from './dashMotion';
import { textLink } from './links';

const TICKS = 31;
const GAUGE_ARC = 'M30 125 A90 90 0 0 1 210 125';
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
  const r1 = 104;
  const r2 = i % 5 === 0 ? 113 : 109;
  return {
    x1: 120 + r1 * Math.cos(a),
    y1: 125 - r1 * Math.sin(a),
    x2: 120 + r2 * Math.cos(a),
    y2: 125 - r2 * Math.sin(a),
  };
});

/** Corbel semi-circular Gauge: one tweened value drives the arc, knob, ticks and score. */
function SavingsGauge({ score }: { score: number }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const v = useMotionValue(reduce ? clamped : 0);
  const first = useRef(true);

  useEffect(() => {
    if (reduce) {
      v.set(clamped);
      return;
    }
    const c = animate(v, clamped, {
      duration: 0.9,
      delay: first.current ? 0.2 : 0,
      ease: DASH_IN_OUT,
    });
    first.current = false;
    return () => c.stop();
  }, [clamped, reduce, v]);

  const len = useTransform(v, (x) => x / 100);
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI));
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI));
  const txt = useTransform(v, (x) => `${Math.round(x)}%`);
  const [lit, setLit] = useState(reduce ? Math.round((clamped / 100) * (TICKS - 1)) : -1);

  useMotionValueEvent(v, 'change', (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (TICKS - 1)) : -1;
    setLit((p) => (p === n ? p : n));
  });

  return (
    <div className="relative mx-auto w-full max-w-[230px]">
      <svg
        viewBox="0 0 240 136"
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label={`Savings actioned ${clamped}% of identified`}
      >
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--cb-oc-1)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--cb-oc-2)' }} />
            <stop offset="1" style={{ stopColor: 'var(--cb-oc-3)' }} />
          </linearGradient>
        </defs>
        <g>
          {TICK_LINES.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="#fbf6ef"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ opacity: i <= lit ? 0.85 : 0.16, transition: 'opacity .25s' }}
            />
          ))}
        </g>
        <path
          d={GAUGE_ARC}
          fill="none"
          stroke="var(--cb-oc-well)"
          strokeWidth={15}
          strokeLinecap="round"
        />
        <motion.path
          d={GAUGE_ARC}
          fill="none"
          stroke={`url(#${id}g)`}
          strokeWidth={15}
          strokeLinecap="round"
          style={{ pathLength: len }}
        />
        <motion.circle r={9} cx={kx} cy={ky} fill="#6e4848" stroke="#fbf6ef" strokeWidth={3} />
        <motion.circle r={3.5} cx={kx} cy={ky} fill="#fbf6ef" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5">
        <motion.b className="text-[30px] font-semibold leading-none tracking-[-0.03em] text-[#fbf6ef]">
          {txt}
        </motion.b>
        <small className="text-[11px] font-medium text-[#fbf6ef]/70">actioned of identified</small>
      </div>
    </div>
  );
}

interface Tile {
  label: string;
  amount: number;
  sub: string;
  page: string;
  text: string;
  bar: string;
  /** Look only: the stage's colour in the pipeline. */
  tone: 'slate' | 'indigo' | 'amber' | 'emerald';
}

function buildTiles({ savingsStages: s }: Pick<DashboardSummary, 'savingsStages'>): Tile[] {
  return [
    {
      label: 'Identified',
      amount: s.identified.amount,
      sub: `${s.identified.ideas} ideas found`,
      page: 'savings-ideas',
      text: 'text-slate-600',
      bar: 'bg-slate-500',
      tone: 'slate',
    },
    {
      label: 'Approved',
      amount: s.approved.amount,
      sub: `${s.approved.changes} changes approved`,
      page: 'approvals',
      text: 'text-primary',
      bar: 'bg-primary',
      tone: 'indigo',
    },
    {
      label: 'Avoided',
      amount: s.avoided.amount,
      sub: 'Changed at the vendor, proof pending',
      page: 'execution',
      text: 'text-warning',
      bar: 'bg-warning',
      tone: 'amber',
    },
    {
      label: 'Realised',
      amount: s.realised.amount,
      sub: 'Verified with invoice',
      page: 'execution?status=realised',
      text: 'text-success',
      bar: 'bg-success',
      tone: 'emerald',
    },
  ];
}

/** "Savings progress": Corbel ocean gauge + four stages sized against what was identified. */
export function SavingsProgress({ summary, slug }: { summary: DashboardSummary; slug: string }) {
  const total = Math.max(summary.savingsStages.identified.amount, 1);
  const actioned =
    summary.savingsStages.approved.amount +
    summary.savingsStages.avoided.amount +
    summary.savingsStages.realised.amount;
  const actionedPct = Math.min(100, Math.round((actioned / total) * 100));
  const rise = useRise();

  return (
    <MotionCard
      className="sw-rise sw-pipeline p-5"
      role="region"
      aria-labelledby="progress-title"
      {...rise(8)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="progress-title" className="font-semibold">
          Savings progress
        </h2>
        <Link to={paths.companyPage(slug, 'execution')} className={`${textLink} text-xs`}>
          See execution tasks
        </Link>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
        <div className="sw-ocean flex flex-col justify-between gap-3 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#fbf6ef]/80">Execution rate</span>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-[#fed7a5]">
              {formatINR(summary.savingsStages.realised.amount)} verified
            </span>
          </div>
          <SavingsGauge score={actionedPct} />
          <Link
            to={paths.companyPage(slug, 'savings-ideas')}
            className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-[#fbf6ef]/90 underline decoration-white/30 underline-offset-4 hover:decoration-white"
          >
            Review savings ideas <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex flex-col justify-between gap-4">
          <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
            {buildTiles(summary).map((tile, index) => (
              <li key={tile.label} className={`sw-stage sw-stage--${tile.tone} relative`}>
                <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
                <Link
                  to={paths.companyPage(slug, tile.page)}
                  className={`mt-0.5 inline-block rounded-sm font-heading text-2xl font-bold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tile.text}`}
                >
                  {formatINR(tile.amount)}
                </Link>
                <div
                  className="sw-track sw-hatch mt-2 h-2 overflow-hidden rounded-full"
                  aria-hidden="true"
                >
                  <GrowBar
                    pct={(tile.amount / total) * 100}
                    delay={index * 0.14}
                    className={`sw-fill block h-full rounded-full ${tile.bar}`}
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{tile.sub}</p>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            A saving is realised only after the vendor change is checked and a lower invoice or
            credit note is attached.
          </p>
        </div>
      </div>
    </MotionCard>
  );
}
