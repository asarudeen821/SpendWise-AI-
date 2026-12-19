import { Check } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { AuroraBackground } from '@/components/design/Backgrounds';
import { RotatingText } from '@/components/design/RotatingText';
import { cn } from '@/lib/utils';
import type { BrandContent } from './brandContent';

interface BrandPanelProps {
  content: BrandContent;
}

/** Left column of the Sign in and Sign up screens. Under 1024px only the logo bar shows. */
export function BrandPanel({ content }: BrandPanelProps) {
  const { headline, listStyle, items, footer, headlineWidth, rotating } = content;
  const List = listStyle === 'steps' ? 'ol' : 'ul';

  return (
    <aside className="relative isolate flex flex-col overflow-hidden bg-brand-navy px-5 py-4 text-white sm:px-8 lg:px-14 lg:py-12">
      {/* Redesign: calm aurora behind the brand panel (wide screens only) */}
      <AuroraBackground className="-z-10 hidden lg:block" />
      <Logo tone="light" />

      <div className="my-auto hidden py-12 lg:block">
        <p
          className={cn(
            'font-heading text-[40px] font-bold leading-[1.12] xl:text-[44px]',
            headlineWidth,
          )}
        >
          {headline}
        </p>
        <p className="sw-fade mt-5 flex flex-wrap items-center gap-2 text-base">
          SpendWise helps you <RotatingText texts={rotating} />
        </p>
        <List
          className={cn(
            'mt-6 text-[15px] text-indigo-100',
            listStyle === 'steps' ? 'space-y-5' : 'space-y-3',
          )}
        >
          {items.map((item, index) =>
            listStyle === 'steps' ? (
              <li key={item.title} className="flex gap-4">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/30 text-sm font-semibold text-white"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span>
                  <span className="block font-semibold text-white">{item.title}</span>
                  {item.detail && <span className="block text-indigo-200">{item.detail}</span>}
                </span>
              </li>
            ) : (
              <li key={item.title} className="flex items-center gap-3">
                <Check className="size-4 shrink-0 text-indigo-300" aria-hidden="true" />
                {item.title}
              </li>
            ),
          )}
        </List>
      </div>

      <p className="hidden text-xs text-indigo-300 lg:block">{footer}</p>
    </aside>
  );
}
