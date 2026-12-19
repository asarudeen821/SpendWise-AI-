import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, Layers, Sparkles, Wallet } from 'lucide-react';
import type { PersonApp, PersonDetail } from '@/api/people';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';
import { avatarFor, lastUsed, Pill, plural, TAG, USAGE } from './labels';

interface Props {
  detail: PersonDetail;
  /** Whether the signed-in person may send this app's seats (role, and own apps for an app owner). */
  canAct: (app: PersonApp) => boolean;
  onSend: (subscriptionIds: string[]) => void;
  sending: boolean;
  /** Phones: back to the list. */
  onBack: (() => void) | null;
}

const PANEL_EASE = [0.16, 1, 0.3, 1] as const;

const ACTION_LABEL = {
  SUGGEST_REMOVING: 'Suggest removing',
  REMOVE_SEAT: 'Remove seat',
  REASSIGN: 'Reassign',
} as const;

const APP_TINTS = [
  'bg-indigo-500/12 text-indigo-700',
  'bg-sky-500/12 text-sky-700',
  'bg-emerald-500/12 text-emerald-700',
  'bg-amber-500/12 text-amber-700',
  'bg-rose-500/12 text-rose-700',
  'bg-violet-500/12 text-violet-700',
];

function appTint(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return APP_TINTS[h % APP_TINTS.length]!;
}

/** The chosen person: hero header, callout, pastel figures, seat health bar, and every app they have. */
export function PersonPanel({ detail, canAct, onSend, sending, onBack }: Props) {
  const reduce = useReducedMotion();
  const { person, kpis, apps } = detail;
  const left = person.status === 'LEFT';
  const pill =
    detail.tag === 'UNUSED'
      ? { label: 'Has unused seats', className: TAG.UNUSED.className }
      : detail.tag === 'ALL_IN_USE'
        ? { label: 'All in use', className: TAG.ALL_IN_USE.className }
        : { label: detail.statusLabel, className: TAG[detail.tag].className };

  // What the buttons send: seats still to decide that this person may act on
  const sendable = apps.filter(
    (a) => detail.freeable.subscriptionIds.includes(a.subscriptionId) && canAct(a),
  );
  const sendableSaving = sendable.reduce((n, a) => n + a.cost.value, 0);
  const contact = [
    person.email,
    person.team,
    person.manager ? `manager ${person.manager.name}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const inUseCount = apps.filter((a) => a.usage === 'IN_USE').length;
  const rarelyCount = apps.filter((a) => a.usage === 'RARELY_USED').length;
  const notUsedCount = apps.filter((a) => a.usage === 'NOT_USED').length;
  const totalApps = Math.max(apps.length, 1);

  return (
    <motion.article
      aria-labelledby="person-name"
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.45, ease: PANEL_EASE }}
      className="grid gap-5"
    >
      {/* Hero header */}
      <div className="border-b border-border/70 bg-gradient-to-br from-slate-50/90 via-card to-indigo-50/40 p-4 sm:p-6">
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 mb-3 justify-self-start"
            onClick={onBack}
          >
            <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
            Back to people
          </Button>
        )}

        <header className="flex flex-wrap items-start gap-4">
          <span className="rounded-full ring-2 ring-white shadow-sm">
            <UserAvatar
              name={person.name}
              avatar={avatarFor(person.name, person.initials)}
              size="md"
            />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="person-name" className="font-heading text-xl font-semibold leading-tight">
              {person.name}
            </h2>
            <p className="mt-1 break-words text-sm text-muted-foreground">{contact}</p>
          </div>
          <Pill className={pill.className}>{pill.label}</Pill>
        </header>

        {detail.banner && (
          <div
            role="note"
            className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft/90 p-3.5 text-sm shadow-xs"
          >
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning"
            >
              {left ? <AlertTriangle className="size-4" /> : <Sparkles className="size-4" />}
            </span>
            <p className="min-w-0 flex-1 leading-snug">{detail.banner}</p>
            {left && sendable.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={sending}
                onClick={() => onSend(sendable.map((a) => a.subscriptionId))}
              >
                Send all for approval
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-5 px-4 pb-5 sm:px-6 sm:pb-6">
        <section
          aria-label={`${person.name}: figures`}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <Figure
            label="Apps assigned"
            value={kpis.apps.toLocaleString('en-IN')}
            tone="sky"
            icon={<Layers className="size-4" aria-hidden="true" />}
          />
          <Figure
            label="Yearly cost"
            value={formatINR(kpis.yearlyCost.value)}
            tone="mint"
            icon={<Wallet className="size-4" aria-hidden="true" />}
          />
          <Figure
            label="Not used in 90 days"
            value={`${kpis.unused.count.toLocaleString('en-IN')} · ${formatINR(kpis.unused.yearlyCost.value)}`}
            danger={kpis.unused.count > 0}
            tone={kpis.unused.count > 0 ? 'coral' : 'mint'}
          />
        </section>

        <section aria-labelledby="their-apps" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h3 id="their-apps" className="font-semibold">
                Their apps
              </h3>
              {apps.length > 0 && (
                <div
                  aria-hidden="true"
                  className="hidden h-2 w-24 overflow-hidden rounded-full bg-muted sm:flex"
                  title={`${inUseCount} in use · ${rarelyCount} rarely used · ${notUsedCount} not used`}
                >
                  {inUseCount > 0 && (
                    <motion.span
                      className="h-full bg-emerald-500"
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${(inUseCount / totalApps) * 100}%` }}
                      transition={{ duration: 0.7, ease: PANEL_EASE }}
                    />
                  )}
                  {rarelyCount > 0 && (
                    <motion.span
                      className="h-full bg-amber-400"
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${(rarelyCount / totalApps) * 100}%` }}
                      transition={{ duration: 0.7, ease: PANEL_EASE, delay: 0.08 }}
                    />
                  )}
                  {notUsedCount > 0 && (
                    <motion.span
                      className="h-full bg-rose-500"
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${(notUsedCount / totalApps) * 100}%` }}
                      transition={{ duration: 0.7, ease: PANEL_EASE, delay: 0.16 }}
                    />
                  )}
                </div>
              )}
            </div>
            {!left && sendable.length > 0 && (
              <Button
                type="button"
                size="sm"
                className="rounded-full shadow-xs"
                disabled={sending}
                onClick={() => onSend(sendable.map((a) => a.subscriptionId))}
              >
                Free {plural(sendable.length, 'seat')} · save {formatINR(sendableSaving)}
              </Button>
            )}
          </div>
          {apps.length === 0 ? (
            <p className="text-sm text-muted-foreground">{person.name} has no app seats.</p>
          ) : (
            <ul aria-label={`${person.name}'s apps`} className="grid gap-2.5">
              {apps.map((a, index) => (
                <AppRow
                  key={a.subscriptionId}
                  app={a}
                  person={person.name}
                  canAct={canAct(a)}
                  sending={sending}
                  index={index}
                  onSend={() => onSend([a.subscriptionId])}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </motion.article>
  );
}

const FIGURE_TONE = {
  sky: 'bg-gradient-to-br from-sky-50/90 to-indigo-50/70 border-sky-200/70',
  mint: 'bg-gradient-to-br from-emerald-50/80 to-teal-50/60 border-emerald-200/70',
  coral: 'bg-gradient-to-br from-rose-50/90 to-orange-50/60 border-rose-200/70',
} as const;

function Figure({
  label,
  value,
  danger,
  tone,
  icon,
}: {
  label: string;
  value: string;
  danger?: boolean;
  tone: keyof typeof FIGURE_TONE;
  icon?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border p-3.5 transition-shadow hover:shadow-xs',
        FIGURE_TONE[tone],
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span>{label}</span>
        {icon && <span className="opacity-70">{icon}</span>}
      </div>
      <p
        className={cn(
          'mt-1.5 font-heading text-xl font-semibold tabular-nums',
          danger && 'text-danger',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function AppRow({
  app,
  person,
  canAct,
  sending,
  index,
  onSend,
}: {
  app: PersonApp;
  person: string;
  canAct: boolean;
  sending: boolean;
  index: number;
  onSend: () => void;
}) {
  const reduce = useReducedMotion();
  const usage = USAGE[app.usage];
  const inApproval = app.idea !== null && app.idea.status !== 'OPEN';
  let action: React.ReactNode = null;
  if (inApproval) {
    action = (
      <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
        In approval
      </span>
    );
  } else if (app.action === 'KEEP') {
    action = <span className="text-sm text-muted-foreground">Keep</span>;
  } else if (canAct) {
    const label = ACTION_LABEL[app.action];
    action = (
      <Button
        type="button"
        variant="link"
        size="link"
        disabled={sending}
        aria-label={`${label} ${app.app} for ${person}`}
        className={cn(
          'text-sm font-semibold',
          app.action === 'SUGGEST_REMOVING' && 'text-danger hover:text-danger/80',
        )}
        onClick={onSend}
      >
        {label}
      </Button>
    );
  }
  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduce ? 0 : 0.4,
        ease: PANEL_EASE,
        delay: Math.min(index, 8) * 0.04,
      }}
      aria-label={`${app.app}, ${app.plan} plan, ${lastUsed(app.lastUsedDays)}, ${formatINR(app.cost.value)} a year, ${usage.label}`}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border/80 bg-card/80 p-3.5 transition-all duration-200 hover:border-primary/25 hover:bg-card hover:shadow-xs"
    >
      <span
        aria-hidden="true"
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold',
          appTint(app.app),
        )}
      >
        {app.app.charAt(0)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{app.app}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {lastUsed(app.lastUsedDays)} · {formatINR(app.cost.value)}/yr
        </span>
      </span>
      <Pill className={usage.className}>{usage.label}</Pill>
      <span className="w-full text-right sm:w-36">{action}</span>
    </motion.li>
  );
}

export function PersonPanelSkeleton() {
  return (
    <div role="status" aria-label="Loading person" className="grid gap-5 p-4 sm:p-6">
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <Skeleton className="h-12" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  );
}
