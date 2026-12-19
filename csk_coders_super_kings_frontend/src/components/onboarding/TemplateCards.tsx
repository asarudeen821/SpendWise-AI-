import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { downloadTemplate } from '@/api/imports';
import { Button } from '@/components/ui/button';
import { TEMPLATES, type TemplateKind } from '@/lib/onboardingOptions';
import { cn } from '@/lib/utils';

/** Card tint, tag and colours per template. Presentation only. */
const LOOK: Record<
  TemplateKind,
  { card: string; icon: string; tag: string; link: string; badge: string }
> = {
  subscriptions: {
    card: 'bg-[#faf6f5]',
    icon: 'text-[#6e4848]',
    link: 'text-[#6e4848]',
    tag: 'Start here',
    badge: 'bg-[#20212B] text-white',
  },
  procurement: {
    card: 'bg-[#ffe8dc]',
    icon: 'text-[#b45309]',
    link: 'text-[#b4380a]',
    tag: 'Optional',
    badge: 'bg-white text-[#b4380a]',
  },
  employees: {
    card: 'bg-[#dcefff]',
    icon: 'text-[#1d4ed8]',
    link: 'text-[#1d4ed8]',
    tag: 'Recommended',
    badge: 'bg-white text-[#1d4ed8]',
  },
  usage: {
    card: 'bg-[#dcf7e8]',
    icon: 'text-[#047857]',
    link: 'text-[#047857]',
    tag: 'Recommended',
    badge: 'bg-white text-[#047857]',
  },
  invoices: {
    card: 'bg-[#ffe1ec]',
    icon: 'text-[#be185d]',
    link: 'text-[#be185d]',
    tag: 'Optional',
    badge: 'bg-white text-[#be185d]',
  },
};

/** The five CSV templates, each with a download link. */
export function TemplateCards() {
  const [busy, setBusy] = useState<TemplateKind | null>(null);

  async function download(kind: TemplateKind) {
    setBusy(kind);
    try {
      await downloadTemplate(kind);
    } catch {
      toast.error("We couldn't download the template. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="templates-heading" className="grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="templates-heading" className="text-lg font-semibold">
          Start from a template
        </h2>
        <p className="text-sm text-muted-foreground">
          Pick one, download it, fill it in, drop it below
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {TEMPLATES.map((template) => {
          const look = LOOK[template.kind];
          return (
            <li
              key={template.kind}
              className={cn(
                'flex min-h-[200px] flex-col gap-3 rounded-3xl p-4',
                look.card,
                template.kind === 'subscriptions' && 'ring-2 ring-primary',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="grid size-10 place-items-center rounded-xl bg-white shadow-sm">
                  <FileSpreadsheet className={cn('size-5', look.icon)} aria-hidden="true" />
                </span>
                <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', look.badge)}>
                  {look.tag}
                </span>
              </div>
              <div className="grid gap-1">
                <p className="text-lg font-semibold leading-snug text-foreground">
                  {template.title}
                </p>
                <p className="text-sm leading-snug text-muted-foreground">{template.detail}</p>
              </div>
              <Button
                type="button"
                variant="link"
                size="link"
                className={cn('mt-auto justify-start font-semibold no-underline', look.link)}
                onClick={() => void download(template.kind)}
                disabled={busy === template.kind}
                aria-label={`Download ${template.title} template`}
              >
                <Download aria-hidden="true" className="!size-3.5" />
                {busy === template.kind ? 'Downloading…' : 'Download template'}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
