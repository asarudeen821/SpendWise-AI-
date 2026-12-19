import { INVITE_ROLES } from '@/lib/onboardingOptions';

/** What each role can do, word for word from the board. */
export function RoleCards() {
  return (
    <section aria-labelledby="roles-heading" className="grid gap-3">
      <h2 id="roles-heading" className="text-sm font-semibold">
        What each role can do
      </h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        {INVITE_ROLES.map((role) => (
          <div key={role.value} className="rounded-card border border-border bg-card p-3">
            <dt className="text-sm font-semibold">{role.label}</dt>
            <dd className="mt-0.5 text-sm text-muted-foreground">{role.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
