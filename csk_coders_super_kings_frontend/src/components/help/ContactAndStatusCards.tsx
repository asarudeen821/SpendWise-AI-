import { ExternalLink } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { SUPPORT_CONTACT } from '@/lib/helpStatic';

const linkClass =
  'rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function ContactCard() {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-foreground">Other ways to reach us</h2>
      <div className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
        <p>
          Email{' '}
          <a href={`mailto:${SUPPORT_CONTACT.email}`} className={linkClass}>
            {SUPPORT_CONTACT.email}
          </a>
        </p>
        <p>
          Phone:{' '}
          <a href={`tel:${SUPPORT_CONTACT.phone.replace(/\s+/g, '')}`} className={linkClass}>
            {SUPPORT_CONTACT.phone}
          </a>
        </p>
        <p>{SUPPORT_CONTACT.hours}</p>
        <p className="pt-1">
          <a
            href={SUPPORT_CONTACT.statusPageUrl}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center gap-1.5 text-xs ${linkClass}`}
          >
            <span>{SUPPORT_CONTACT.statusPageLabel}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </p>
      </div>
    </Card>
  );
}
