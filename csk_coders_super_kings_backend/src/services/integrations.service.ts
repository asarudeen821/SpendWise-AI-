import { generators } from 'openid-client';
import { env } from '../config/env';
import { catalogEntry, CATALOG, type CatalogEntry } from '../lib/integrationsCatalog';
import { decryptSecret, encryptSecret, openSecret, sealSecret } from '../lib/crypto';
import { logger } from '../lib/logger';
import { writeAudit } from '../lib/audit';
import { notify } from '../lib/notify';
import { notFound, unprocessable, validation } from '../lib/errors';
import type { TenantDb } from '../lib/tenant';
import { withTenant } from '../lib/tenant';
import { App, ImportBatch, Integration, IntegrationOauthState, Membership, Merchant, UsageEvent } from '../models';
import type { IntegrationStatus } from '../models/Integration';
import type { OAuthReturnTo } from '../validators/integrations';
import { apiBaseUrl, discover, providerConfig } from './oauth.service';

/** Connected systems are read again this often. */
export const SYNC_EVERY_HOURS = 6;
const OAUTH_TTL_MS = 10 * 60 * 1000;

/** Demo companies connect without real credentials: the systems are simulated from fixtures. Production needs real ones. */
export const demoConnectors = () => process.env.INTEGRATIONS_DEMO !== 'false' && env.NODE_ENV !== 'production';

// ---------------------------------------------------------------- what the screen reads

export const serializeIntegration = (c: CatalogEntry, row: Integration | undefined) => {
  const status: IntegrationStatus = row?.status ?? 'OFF';
  return {
    key: c.key,
    name: c.name,
    group: c.group,
    status,
    description: c.description,
    capabilities: row?.capabilities?.length ? row.capabilities : c.capabilities,
    lastSyncAt: row?.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    lastFileAt: row?.lastFileAt ? row.lastFileAt.toISOString() : null,
    autoEveryHours: status === 'CONNECTED' || status === 'NEEDS_ATTENTION' ? SYNC_EVERY_HOURS : null,
    issue: status === 'NEEDS_ATTENTION' ? (row?.lastError ?? 'The connection needs to be set up again.') : null,
    uploadKind: c.uploadKind,
    canUploadInstead: true,
    connectWith: c.auth,
  };
};

/** Hours until the next automatic sync (they run on the 6-hour marks of the server clock). */
export const nextSyncInHours = (now = new Date()) => {
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(Math.floor(now.getHours() / SYNC_EVERY_HOURS) * SYNC_EVERY_HOURS + SYNC_EVERY_HOURS);
  return Math.max(1, Math.round((next.getTime() - now.getTime()) / 3_600_000));
};

export async function listIntegrations(db: TenantDb) {
  const rows = await db.find(Integration, {});
  const items = CATALOG.map((c) => serializeIntegration(c, rows.find((r) => r.key === c.key)));

  const liveApps = await App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('_id');
  const appIds = liveApps.map((a) => a.id);
  const usedAppIds = appIds.length ? await UsageEvent.distinct('appId', db.scope({ appId: { $in: appIds } })) : [];
  const connected = items.filter((i) => i.status === 'CONNECTED' || i.status === 'CSV').length;
  // "Last full sync" is when the oldest connection was last read: everything is at least this fresh
  const synced = items.filter((i) => i.status === 'CONNECTED' && i.lastSyncAt).map((i) => i.lastSyncAt as string).sort();
  return {
    items,
    summary: {
      connected,
      vendorApps: { withUsage: usedAppIds.length, total: appIds.length },
      needsAttention: items.filter((i) => i.status === 'NEEDS_ATTENTION').length,
      lastFullSyncAt: synced[0] ?? null,
      nextSyncInHours: nextSyncInHours(),
    },
  };
};

const entryOrThrow = (key: string): CatalogEntry => {
  const c = catalogEntry(key);
  if (!c) throw notFound('We could not find that system');
  return c;
};

async function rowFor(db: TenantDb, key: string) {
  return db.findOne(Integration, { key });
}

// ---------------------------------------------------------------- credentials

interface Credentials {
  accessToken: string;
  refreshToken?: string;
  /** ISO time the access token stops working, when the provider says. */
  expiresAt?: string;
}

async function saveCredentials(db: TenantDb, c: CatalogEntry, creds: Credentials) {
  const sealed = encryptSecret(JSON.stringify(creds));
  const values = {
    status: 'CONNECTED' as const,
    credentialsCiphertext: sealed.ciphertext,
    credentialsIv: sealed.iv,
    credentialsAuthTag: sealed.authTag,
    lastError: null,
    capabilities: c.capabilities,
  };
  const existing = await rowFor(db, c.key);
  if (existing) await db.updateOne(Integration, { _id: existing.id }, { $set: values });
  else await db.create(Integration, { key: c.key, ...values });
}

async function readCredentials(db: TenantDb, key: string): Promise<Credentials | null> {
  const row = await Integration.findOne(db.scope({ key })).select('+credentialsCiphertext +credentialsIv +credentialsAuthTag');
  if (!row?.credentialsCiphertext || !row.credentialsIv || !row.credentialsAuthTag) return null;
  try {
    return JSON.parse(
      decryptSecret({ ciphertext: row.credentialsCiphertext, iv: row.credentialsIv, authTag: row.credentialsAuthTag }),
    ) as Credentials;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- connect

export type ConnectOutcome =
  | { kind: 'redirect'; url: string }
  | { kind: 'connected'; integration: ReturnType<typeof serializeIntegration> };

/**
 * OAuth systems (Google, Microsoft) send the person to the provider's page (state + PKCE) when the provider is set up
 * on this server. Every other case stores the key the person gave; demo companies may leave it out.
 */
export async function connect(
  db: TenantDb, userId: string, key: string, token?: string, returnTo: OAuthReturnTo = 'integrations',
): Promise<ConnectOutcome> {
  const c = entryOrThrow(key);
  if (!token && c.auth === 'oauth' && c.oauthProvider && providerConfig(c.oauthProvider)) {
    return { kind: 'redirect', url: await startOAuth(db, userId, c, returnTo) };
  }
  if (!token) {
    if (!demoConnectors()) throw validation({ token: `Paste the ${c.auth === 'oauth' ? 'access token' : 'API key'} for ${c.name}` });
    token = `demo-${c.key}`;
  }
  await saveCredentials(db, c, { accessToken: token });
  const row = await rowFor(db, key);
  return { kind: 'connected', integration: serializeIntegration(c, row ?? undefined) };
}

const redirectUri = (provider: string) => `${apiBaseUrl()}/api/integrations/oauth/${provider}/callback`;

const SCOPES: Record<'google' | 'microsoft', string> = {
  google: 'https://www.googleapis.com/auth/admin.directory.user.readonly https://www.googleapis.com/auth/admin.reports.usage.readonly',
  microsoft: 'User.Read.All Reports.Read.All offline_access',
};

async function startOAuth(db: TenantDb, userId: string, c: CatalogEntry, returnTo: OAuthReturnTo): Promise<string> {
  const provider = c.oauthProvider!;
  const cfg = providerConfig(provider)!;
  const issuer = await discover(cfg.issuer);
  const client = new issuer.Client({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uris: [redirectUri(provider)], response_types: ['code'] });
  const state = generators.state();
  const verifier = generators.codeVerifier();
  await IntegrationOauthState.create({
    _id: state,
    merchantId: db.merchantId,
    userId,
    key: c.key,
    verifierSealed: sealSecret(verifier),
    returnTo,
    expiresAt: new Date(Date.now() + OAUTH_TTL_MS),
  });
  return client.authorizationUrl({
    scope: SCOPES[provider],
    state,
    code_challenge: generators.codeChallenge(verifier),
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
  });
}

/** Where the browser goes after the provider's page: the Integrations screen, or the onboarding wizard. */
export const returnUrl = async (merchantId: string | null, result: string, returnTo: string = 'integrations') => {
  if (merchantId && returnTo === 'onboarding') return `${env.WEB_ORIGIN}/onboarding?${result}`;
  let slug = '';
  if (merchantId) slug = (await Merchant.findById(merchantId).select('slug'))?.slug ?? '';
  const path = slug ? `/m/${encodeURIComponent(slug)}/integrations` : '/companies';
  return `${env.WEB_ORIGIN}${path}?${result}`;
};

/** The provider's redirect: no signed-in user, only the one-time state. Stores the tokens, then the browser is sent back. */
export async function finishOAuth(provider: 'google' | 'microsoft', params: Record<string, string>): Promise<string> {
  const state = params.state ?? '';
  const row = state ? await IntegrationOauthState.findById(state) : null;
  const c = row ? catalogEntry(row.key) : undefined;
  if (!row || !c || c.oauthProvider !== provider || row.expiresAt.getTime() < Date.now()) {
    return returnUrl(row?.merchantId ?? null, 'error=invalid_state', row?.returnTo);
  }
  await IntegrationOauthState.deleteOne({ _id: row._id }); // one time only
  if (params.error || !params.code) {
    return returnUrl(row.merchantId, `error=${encodeURIComponent(params.error ?? 'cancelled')}`, row.returnTo);
  }

  const cfg = providerConfig(provider);
  if (!cfg) return returnUrl(row.merchantId, 'error=not_configured', row.returnTo);
  try {
    const issuer = await discover(cfg.issuer);
    const client = new issuer.Client({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uris: [redirectUri(provider)], response_types: ['code'] });
    const tokens = await client.oauthCallback(redirectUri(provider), params, { state, code_verifier: openSecret(row.verifierSealed) });
    if (!tokens.access_token) throw new Error('no access token');
    await withTenant(row.merchantId, async (db) => {
      await saveCredentials(db, c, {
        accessToken: tokens.access_token as string,
        refreshToken: tokens.refresh_token,
        expiresAt: tokens.expires_at ? new Date(tokens.expires_at * 1000).toISOString() : undefined,
      });
      await writeAudit(
        { merchantId: row.merchantId, actorId: row.userId, requestId: null },
        'integration.connect', 'Integration', null, `Connected ${c.name}`, { key: c.key },
      );
    });
    return returnUrl(row.merchantId, `connected=${c.key}`, row.returnTo);
  } catch (err) {
    logger.warn({ key: c.key, err: (err as Error).message }, 'integration oauth callback failed');
    return returnUrl(row.merchantId, 'error=provider_failed', row.returnTo);
  }
}

// ---------------------------------------------------------------- sync

export class TokenExpiredError extends Error {}

/**
 * One read of a connected system. Real calls to each provider are not wired yet; the demo reads fixtures,
 * but everything around it (token, status, errors, notices) is the real code path.
 * A token that has passed its expiry, or is marked "expired", fails the way a rejected token does.
 */
async function readSystem(c: CatalogEntry, creds: Credentials): Promise<{ records: number }> {
  if (creds.expiresAt && Date.parse(creds.expiresAt) < Date.now()) throw new TokenExpiredError('The sign-in expired');
  if (/expired|revoked/i.test(creds.accessToken)) throw new TokenExpiredError('The provider rejected the saved sign-in');
  const seed = [...c.key].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  return { records: 40 + (seed % 160) };
}

/**
 * Runs one sync now. A failure is not an error response: the row is saved as NEEDS_ATTENTION (so the screen shows
 * "Fix connection") and the company's admins are told.
 */
export async function sync(db: TenantDb, key: string) {
  const c = entryOrThrow(key);
  const row = await rowFor(db, key);
  if (!row || (row.status !== 'CONNECTED' && row.status !== 'NEEDS_ATTENTION')) {
    throw unprocessable('Connect this system before syncing it', 'NOT_CONNECTED');
  }
  const creds = await readCredentials(db, key);
  let outcome: { ok: true; records: number } | { ok: false; message: string };
  if (!creds) outcome = { ok: false, message: 'The saved sign-in could not be read. Connect again.' };
  else {
    try {
      outcome = { ok: true, ...(await readSystem(c, creds)) };
    } catch (err) {
      outcome = {
        ok: false,
        message: err instanceof TokenExpiredError ? `${err.message}. Reconnect to keep ${c.name} up to date.` : `We could not reach ${c.name}. We will try again.`,
      };
    }
  }

  if (outcome.ok) {
    await db.updateOne(Integration, { _id: row.id }, { $set: { status: 'CONNECTED', lastSyncAt: new Date(), lastError: null } });
  } else {
    const wasFine = row.status !== 'NEEDS_ATTENTION';
    await db.updateOne(Integration, { _id: row.id }, { $set: { status: 'NEEDS_ATTENTION', lastError: outcome.message } });
    if (wasFine) await tellAdmins(db, c, outcome.message);
  }
  return { integration: serializeIntegration(c, (await rowFor(db, key)) ?? undefined), ok: outcome.ok, records: outcome.ok ? outcome.records : 0 };
}

async function tellAdmins(db: TenantDb, c: CatalogEntry, message: string) {
  const admins = await Membership.find({ merchantId: db.merchantId, role: { $in: ['OWNER', 'ADMIN'] } }).select('userId');
  await notify(admins.map((m) => m.userId), 'integration.needs_attention', `${c.name} needs attention`, message, 'integrations');
}

/** The 6-hourly job: every company's connected systems, one after the other. A failing system never stops the rest. */
export async function syncAllCompanies() {
  const companies = await Merchant.find({ paused: false }).select('_id');
  let synced = 0;
  let failed = 0;
  for (const company of companies) {
    try {
      await withTenant(company.id, async (db) => {
        const rows = await db.find(Integration, { status: 'CONNECTED' });
        for (const r of rows) {
          const out = await sync(db, r.key);
          if (out.ok) synced++;
          else failed++;
        }
      });
    } catch (err) {
      failed++;
      logger.error({ merchantId: company.id, err: (err as Error).message }, 'integration sync failed for a company');
    }
  }
  logger.info({ companies: companies.length, synced, failed }, 'integration sync run finished');
  return { companies: companies.length, synced, failed };
}

// ---------------------------------------------------------------- disconnect

/** Deletes the saved credentials and switches the system off. What it already brought in stays. */
export async function disconnect(db: TenantDb, key: string) {
  const c = entryOrThrow(key);
  const row = await rowFor(db, key);
  if (!row || row.status === 'OFF') throw unprocessable('This system is not connected', 'NOT_CONNECTED');
  await db.updateOne(
    Integration,
    { _id: row.id },
    { $set: { status: 'OFF', credentialsCiphertext: null, credentialsIv: null, credentialsAuthTag: null, lastError: null } },
  );
  return serializeIntegration(c, (await rowFor(db, key)) ?? undefined);
}

// ---------------------------------------------------------------- feeding a system from a file

/** After a file is saved: a system that was off (or broken) is now fed by files. A live connection stays live. */
export async function markFileUsed(db: TenantDb, key: string | null) {
  if (!key || !catalogEntry(key)) return;
  const c = catalogEntry(key)!;
  const row = await rowFor(db, key);
  if (!row) {
    await db.create(Integration, { key, status: 'CSV', lastFileAt: new Date(), capabilities: c.capabilities });
    return;
  }
  const values: Record<string, unknown> = { lastFileAt: new Date() };
  if (row.status === 'OFF' || row.status === 'NEEDS_ATTENTION') {
    values.status = 'CSV';
    values.lastError = null;
  }
  await db.updateOne(Integration, { _id: row.id }, { $set: values });
}

// ---------------------------------------------------------------- data checks

export interface DataCheck {
  key: 'company' | 'people' | 'duplicates' | 'prices';
  name: string;
  state: 'PASSED' | 'WARN';
  note: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Four checks, worked out from the files that were checked and the data as it stands now. */
export async function dataChecks(db: TenantDb) {
  const latest = await ImportBatch.findOne(db.scope({})).sort({ createdAt: -1 }).select('-rows');
  const latestChecked = await ImportBatch.findOne(db.scope({ status: { $ne: 'BLOCKED' } }))
    .sort({ createdAt: -1 })
    .select('-rows');

  const nonRetiredApps = await App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name annualCost');
  const nameCounts = new Map<string, number>();
  let noPrice = 0;
  for (const a of nonRetiredApps) {
    const k = a.name.toLowerCase();
    nameCounts.set(k, (nameCounts.get(k) ?? 0) + 1);
    if (a.annualCost === 0) noPrice++;
  }
  let liveDupApps = 0;
  for (const count of nameCounts.values()) {
    if (count > 1) liveDupApps++;
  }

  const blocked = latest?.status === 'BLOCKED';
  const unmatched = latestChecked?.unmatchedEmails ?? 0;
  const dupApps = liveDupApps + (latestChecked?.status === 'PREVIEW' ? latestChecked.duplicateRows : 0);

  const checks: DataCheck[] = [
    { key: 'company', name: 'Right company', state: blocked ? 'WARN' : 'PASSED',
      note: blocked ? 'The last file was for another company, so nothing was imported.' : 'Every file so far was for this company.' },
    { key: 'people', name: 'People matched', state: unmatched > 0 ? 'WARN' : 'PASSED',
      note: unmatched > 0 ? `${plural(unmatched, 'email needs', 'emails need')} a match.` : 'Every email matches a person.' },
    { key: 'duplicates', name: 'Duplicates', state: dupApps > 0 ? 'WARN' : 'PASSED',
      note: dupApps > 0 ? `${plural(dupApps, 'app appears', 'apps appear')} twice.` : 'No app appears twice.' },
    { key: 'prices', name: 'Missing prices', state: noPrice > 0 ? 'WARN' : 'PASSED',
      note: noPrice > 0 ? `${plural(noPrice, 'app has', 'apps have')} no price.` : 'Every app has a price.' },
  ];

  const recent = await ImportBatch.findOne(db.scope({ status: 'COMMITTED', committedAt: { $gt: new Date(Date.now() - 3_600_000) } }))
    .sort({ committedAt: -1 })
    .select('-rows');
  return {
    checks,
    lastImport: recent ? { id: recent.id, rows: recent.goodRows, kind: recent.kind, at: recent.committedAt?.toISOString() ?? null } : null,
  };
}
