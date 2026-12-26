import type { MouseEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ssoStartUrl } from '@/api/auth';
import { Button } from '@/components/ui/button';
import { env } from '@/lib/env';
import { safeNext } from '@/lib/postLoginPath';
import { GoogleColorIcon, GoogleIcon, MicrosoftColorIcon, MicrosoftIcon } from './BrandIcons';

const PROVIDERS = [
  { id: 'google', name: 'Google', Icon: GoogleIcon, ColorIcon: GoogleColorIcon },
  { id: 'microsoft', name: 'Microsoft', Icon: MicrosoftIcon, ColorIcon: MicrosoftColorIcon },
] as const;

const VERB = { signin: 'Continue with', signup: 'Sign up with' } as const;

interface SsoButtonsProps {
  /** Sign in says "Continue with …", Sign up says "Sign up with …". */
  intent?: keyof typeof VERB;
  /** Side by side, showing only each provider's logo in its own colours (the words stay as the accessible name). */
  iconOnly?: boolean;
  /** Where to come back to after SSO. Defaults to the page's own ?next=. */
  next?: string;
}

/** SSO is a full-page redirect to the server, which comes back signed in. */
export function SsoButtons({
  intent = 'signin',
  iconOnly = false,
  next: nextProp,
}: SsoButtonsProps) {
  const [searchParams] = useSearchParams();
  const next = safeNext(nextProp ?? searchParams.get('next'));

  // With mocks on there is no SSO server to go to, so explain instead of showing a 404.
  const onMockClick = (event: MouseEvent<HTMLAnchorElement>, name: string) => {
    if (!env.enableMsw) return;
    event.preventDefault();
    toast.info(
      `${name} ${intent === 'signup' ? 'sign-up' : 'sign-in'} needs the real backend. Use your email address for now.`,
    );
  };

  if (iconOnly) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {PROVIDERS.map(({ id, name, ColorIcon }) => (
          <Button
            key={id}
            asChild
            variant="outline"
            className="h-11 w-full rounded-xl transition [&_svg]:size-5 hover:-translate-y-px hover:border-primary/40 hover:bg-card hover:shadow-md motion-reduce:hover:translate-y-0"
          >
            <a
              href={ssoStartUrl(id, next)}
              onClick={(e) => onMockClick(e, name)}
              aria-label={`${VERB[intent]} ${name}`}
              title={`${VERB[intent]} ${name}`}
            >
              <ColorIcon />
            </a>
          </Button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {PROVIDERS.map(({ id, name, Icon }) => (
        <Button key={id} asChild variant="outline" className="w-full">
          <a href={ssoStartUrl(id, next)} onClick={(e) => onMockClick(e, name)}>
            <Icon className="text-slate-600" />
            {VERB[intent]} {name}
          </a>
        </Button>
      ))}
    </div>
  );
}
