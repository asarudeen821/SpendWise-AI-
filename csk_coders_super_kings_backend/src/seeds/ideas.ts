import 'dotenv/config';
import { hashPassword } from '../lib/auth';
import { withTenant } from '../lib/tenant';
import { App, connectDb, disconnectDb, Membership, Merchant, Recommendation, User } from '../models';
import { acmeIdeas, fingerprintOf, IDEA_OWNERS, novaIdeas, type IdeaSpec } from './recommendations';

const PASSWORD = 'Demo@1234';

/**
 * Adds the demo savings ideas to a company that already exists, without touching anything else.
 * Safe to run again: an idea that is already there (same fingerprint) is left as it is.
 * Owners are created as APP_OWNER users of the company if they are not there yet.
 */
export async function seedIdeas(merchantId: string, specs: IdeaSpec[]) {
  const passwordHash = await hashPassword(PASSWORD);
  const ownerIds = new Map<string, string>();
  for (const [label, o] of Object.entries(IDEA_OWNERS)) {
    if (!specs.some((s) => s.owner === label)) continue;
    let user = await User.findOne({ email: o.email });
    if (!user) {
      user = await User.create({ email: o.email, name: o.name, passwordHash });
    }
    const existingMem = await Membership.findOne({ userId: user.id, merchantId });
    if (!existingMem) {
      await Membership.create({ userId: user.id, merchantId, role: 'APP_OWNER' });
    }
    ownerIds.set(label, user.id);
  }

  return withTenant(merchantId, async (db) => {
    let created = 0;
    for (const s of specs) {
      const fingerprint = fingerprintOf(s);
      if (await db.findOne(Recommendation, { fingerprint })) continue;
      const app = await db.findOne(App, { name: s.app }); // only when the name matches exactly one app
      await db.create(Recommendation, {
        appId: app?.id ?? null,
        appLabel: s.app,
        rule: s.rule,
        action: s.action,
        title: s.title,
        reason: s.reason,
        evidence: s.evidence,
        confidence: s.confidence,
        yearlySaving: s.yearlySaving,
        ownerUserId: ownerIds.get(s.owner) ?? null,
        basis: null,
        fingerprint,
      });
      created++;
    }
    return created;
  });
}

async function main() {
  await connectDb();
  for (const [slug, specs] of [['acme', acmeIdeas()], ['nova', novaIdeas()]] as const) {
    const merchant = await Merchant.findOne({ slug });
    if (!merchant) {
      console.log(`No company "${slug}": run npm run db:seed first.`);
      continue;
    }
    console.log(`${merchant.name}: added ${await seedIdeas(merchant.id, specs)} ideas`);
  }
}

if (require.main === module) {
  main()
    .catch((e) => { console.error('Seeding ideas failed:', e.message ?? e); process.exitCode = 1; })
    .finally(() => disconnectDb());
}
