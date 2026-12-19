import { cn } from '@/lib/utils';

/**
 * SpendWise AI mark: the brand "S" drawn as one flowing stroke, with a small four-point spark at
 * its top right for "AI". Uses currentColor, so it takes the text colour of where it sits.
 * Decoration only (aria-hidden): put the name in text next to it where it needs one.
 * Optional motion (in design.css): .ai-mark-s draws itself in, .ai-mark-spark twinkles.
 */
export function AiMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn('ai-mark', className)}
    >
      <path
        className="ai-mark-s"
        d="M16.6 7.4C15.7 6 14.1 5.2 12.1 5.2 9.5 5.2 7.7 6.6 7.7 8.6c0 4.5 8.8 2.5 8.8 7 0 2-1.9 3.4-4.6 3.4-2 0-3.7-.9-4.6-2.4"
        stroke="currentColor"
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
      />
      <path
        className="ai-mark-spark"
        d="M19.6 1.6l.75 1.9 1.9.75-1.9.75-.75 1.9-.75-1.9-1.9-.75 1.9-.75z"
        fill="currentColor"
      />
      <circle className="ai-mark-dot" cx="4.6" cy="20.2" r="1.05" fill="currentColor" />
    </svg>
  );
}
