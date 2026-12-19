import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import type { DashboardSummary } from '@/api/dashboard';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { DASH_BACK, MotionCard, useRise } from './dashMotion';
import { textLink } from './links';

interface Question {
  question: string;
  answer: string;
  tone?: string;
  /** The screen that proves the answer. */
  page: string;
}

function buildQuestions({ five }: Pick<DashboardSummary, 'five'>): Question[] {
  const inUsePercent = five.seatsTotal ? Math.round((five.seatsInUse / five.seatsTotal) * 100) : 0;
  const n = (value: number) => value.toLocaleString('en-IN');
  return [
    {
      question: 'What software are we paying for?',
      answer: `${n(five.apps)} apps · ${formatINR(five.yearlySpend)} a year`,
      page: 'applications',
    },
    {
      question: 'Who is using it?',
      answer: `${n(five.seatsInUse)} of ${n(five.seatsTotal)} seats in use (${inUsePercent}%)`,
      page: 'usage',
    },
    {
      question: 'Are we paying for unused licences?',
      answer: `${n(five.unusedSeats)} seats unused · ${formatINR(five.unusedValue)}`,
      tone: 'text-danger',
      page: 'licences?filter=unused',
    },
    {
      question: 'What is renewing soon?',
      answer: `${five.renewingIn60Days} in 60 days · ${five.needDecision} need a decision`,
      tone: 'text-warning',
      page: 'renewals',
    },
    {
      question: 'How much can we save?',
      answer: `${formatINR(five.savingsPerYear)} a year (${five.savingsPercent}%)`,
      tone: 'text-success',
      page: 'savings-ideas',
    },
  ];
}

/** "Your 5 big questions, answered": each card links to the screen that proves it. */
export function BigQuestions({ summary, slug }: { summary: DashboardSummary; slug: string }) {
  const rise = useRise();
  const reduce = useReducedMotion();
  return (
    <MotionCard
      className="sw-rise sw-questions p-5"
      aria-labelledby="five-title"
      role="region"
      {...rise(9)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="five-title" className="font-semibold">
          Your 5 big questions, answered
        </h2>
        <Link to={paths.companyPage(slug, 'ask')} className={`${textLink} text-xs`}>
          Ask your own question
        </Link>
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {buildQuestions(summary).map((q, index) => (
          <motion.li
            key={q.question}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduce ? 0 : 0.5, ease: DASH_BACK, delay: 0.16 + index * 0.05 }}
          >
            <Link
              to={paths.companyPage(slug, q.page)}
              className="sw-question flex h-full flex-col gap-2 rounded-control border border-border bg-background/60 p-3 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden="true"
                className="sw-question-num grid size-5 place-items-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary"
              >
                {index + 1}
              </span>
              <span className="text-xs text-muted-foreground">{q.question}</span>
              <span className={cn('text-sm font-semibold leading-snug', q.tone)}>{q.answer}</span>
            </Link>
          </motion.li>
        ))}
      </ol>
    </MotionCard>
  );
}
