import 'dotenv/config';
import { encryptSecret } from '../lib/crypto';
import { withTenant } from '../lib/tenant';
import { connectDb, disconnectDb, Integration, Merchant } from '../models';
import type { IntegrationStatus } from '../models/Integration';
import { catalogEntry } from '../lib/integrationsCatalog';

const HOUR = 3_600_000;

/** [key, status, hours since last read (or file), what is wrong]. */
const DEMO: [string, IntegrationStatus, number, string?][] = [
  ['zoho_books', 'CSV', 24 * 6],
  ['tally', 'CONNECTED', 2],
  ['procurement', 'CSV', 24 * 3],
  ['keka', 'CONNECTED', 1],
  ['okta', 'CONNECTED', 1],
  ['google_workspace', 'CONNECTED', 1],
  ['microsoft365', 'CONNECTED', 2],
  ['slack', 'CONNECTED', 4],
  ['zoom', 'NEEDS_ATTENTION', 24 * 4, 'The provider rejected the saved sign-in. Reconnect to keep Zoom up to date.'],
];

/** A demo set of connected systems. Safe to run again: a system that already has a row is left alone. Credentials are fixtures. */
export async function seedIntegrations(merchantId: string) {
  return withTenant(merchantId, async (db) => {
    let added = 0;
    for (const [key, status, hoursAgo, problem] of DEMO) {
      const c = catalogEntry(key);
      if (!c || (await db.findOne(Integration, { key }))) continue;
      const when = new Date(Date.now() - hoursAgo * HOUR);
      const sealed = status === 'CSV' ? null : encryptSecret(JSON.stringify({ accessToken: problem ? 'expired-demo-token' : `demo-${key}` }));
      await db.create(Integration, {
        key,
        status,
        capabilities: c.capabilities,
        lastSyncAt: status === 'CSV' ? null : when,
        lastFileAt: status === 'CSV' ? when : null,
        lastError: problem ?? null,
        credentialsCiphertext: sealed?.ciphertext ?? null,
        credentialsIv: sealed?.iv ?? null,
        credentialsAuthTag: sealed?.authTag ?? null,
      });
      added++;
    }
    return added;
  });
}

async function main() {
  await connectDb();
  const merchant = await Merchant.findOne({ slug: 'acme' });
  if (!merchant) {
    console.log('No company "acme": run npm run db:seed first.');
    return;
  }
  console.log(`${merchant.name}: added ${await seedIntegrations(merchant.id)} integrations`);
}

if (require.main === module) {
  main()
    .catch((e) => { console.error('Seeding integrations failed:', e.message ?? e); process.exitCode = 1; })
    .finally(() => disconnectDb());
}
