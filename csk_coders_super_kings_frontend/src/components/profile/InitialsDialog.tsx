import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import type { Profile } from '@/api/profile';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AVATAR_COLOURS,
  cleanInitials,
  INITIALS_PATTERN,
  isAvatarColour,
  suggestedColour,
  suggestedInitials,
} from '@/lib/avatar';
import { cn } from '@/lib/utils';

interface InitialsDialogProps {
  profile: Profile;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (value: { initials: string; colour: string }) => void;
}

/** Pick initials and a colour, with a live preview. */
export function InitialsDialog({ profile, open, onOpenChange, busy, onSave }: InitialsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        {/* Mounted per opening, so it starts from the saved avatar each time */}
        <InitialsForm profile={profile} busy={busy} onSave={onSave} />
      </DialogContent>
    </Dialog>
  );
}

function InitialsForm({
  profile,
  busy,
  onSave,
}: Omit<InitialsDialogProps, 'open' | 'onOpenChange'>) {
  const id = useId();
  const suggested = suggestedInitials(profile.name);
  const [start] = useState(() => profile.avatar);
  const [initials, setInitials] = useState(() =>
    start.kind === 'INITIALS' ? start.initials : suggested,
  );
  const [colour, setColour] = useState<string>(() =>
    start.kind === 'INITIALS' && isAvatarColour(start.colour)
      ? start.colour.toUpperCase()
      : AVATAR_COLOURS[0].value,
  );
  const [defaultColour, setDefaultColour] = useState<string>(AVATAR_COLOURS[0].value);
  const [error, setError] = useState<string | null>(null);

  // The colour the server would pick (from the user id). Async: Web Crypto.
  useEffect(() => {
    let live = true;
    void suggestedColour(profile.id).then((c) => {
      if (!live || !c) return;
      setDefaultColour(c);
      if (start.kind !== 'INITIALS') setColour(c);
    });
    return () => {
      live = false;
    };
  }, [profile.id, start.kind]);

  const reset = () => {
    setInitials(suggested);
    setColour(defaultColour);
    setError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!INITIALS_PATTERN.test(initials)) return setError('Use 1 to 3 letters');
    onSave({ initials, colour });
  };

  /** Arrow keys, Home and End pick the next colour and move focus to it (radio group pattern). */
  const onColourKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    const count = AVATAR_COLOURS.length;
    const current = Math.max(
      0,
      AVATAR_COLOURS.findIndex((c) => c.value === colour),
    );
    let next: number;
    if (e.key in step) next = (current + step[e.key]! + count) % count;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = count - 1;
    else return;
    e.preventDefault();
    const value = AVATAR_COLOURS[next]!.value;
    setColour(value);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-colour="${value}"]`)?.focus();
  };

  const preview = initials || '?';
  const colourLabel = AVATAR_COLOURS.find((c) => c.value === colour)?.name ?? 'colour';

  return (
    <>
      <DialogTitle className="font-heading text-xl font-semibold">Use initials</DialogTitle>
      <DialogDescription className="mt-1 text-sm text-muted-foreground">
        {start.kind === 'PHOTO'
          ? 'Your initials replace your photo everywhere in SpendWise.'
          : 'Shown wherever your picture appears in SpendWise.'}
      </DialogDescription>

      <form onSubmit={submit} className="mt-5 grid gap-5" noValidate>
        <div className="flex items-center gap-4">
          <UserAvatar
            name={profile.name}
            avatar={{ kind: 'INITIALS', initials: preview, colour }}
            size="lg"
          />
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Preview
            <span className="sr-only">
              : {preview} on {colourLabel}
            </span>
          </p>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-initials`}>Initials</Label>
          <Input
            id={`${id}-initials`}
            value={initials}
            onChange={(e) => {
              setInitials(cleanInitials(e.target.value));
              setError(null);
            }}
            maxLength={3}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-hint`}
            className="max-w-[160px] uppercase tracking-wider"
          />
          <p
            id={`${id}-hint`}
            className={cn('text-xs', error ? 'text-danger' : 'text-muted-foreground')}
          >
            {error ?? `1 to 3 letters. Suggested: ${suggested}`}
          </p>
        </div>

        <div className="grid gap-2">
          <p id={`${id}-colour`} className="text-sm font-semibold text-foreground">
            Colour
          </p>
          <div
            role="radiogroup"
            aria-labelledby={`${id}-colour`}
            className="flex flex-wrap gap-2"
            onKeyDown={onColourKey}
          >
            {AVATAR_COLOURS.map((c) => {
              const selected = c.value === colour;
              return (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={c.name}
                  title={c.name}
                  // One tab stop for the group; arrow keys move between colours
                  tabIndex={selected ? 0 : -1}
                  data-colour={c.value}
                  onClick={() => setColour(c.value)}
                  className={cn(
                    'grid size-10 cursor-pointer place-items-center rounded-full text-white',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    selected && 'ring-2 ring-foreground ring-offset-2',
                  )}
                  style={{ backgroundColor: c.value }}
                >
                  {selected && <Check className="size-4" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={busy}>
            Reset to suggested
          </Button>
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Use these initials'}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
