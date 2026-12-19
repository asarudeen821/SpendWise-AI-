import { useEffect, useRef, type ReactNode } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

interface StepHeaderProps {
  step: number;
  title: string;
  subtitle: ReactNode;
  /** Browser tab title. */
  documentTitle: string;
}

/** "Step N of 4", the heading and subtitle. Focus moves to the heading when a step opens. */
export function StepHeader({ step, title, subtitle, documentTitle }: StepHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useDocumentTitle(documentTitle);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  return (
    <header className="grid gap-2">
      <p className="w-fit rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
        Step {step} of 4
      </p>
      <h1
        ref={heading}
        tabIndex={-1}
        className="font-heading text-[28px] font-bold leading-tight outline-none sm:text-4xl"
      >
        {title}
      </h1>
      <p className="max-w-[640px] text-muted-foreground sm:text-lg">{subtitle}</p>
    </header>
  );
}
