import { Issuer, generators, type Client } from 'openid-client';
import { env } from '../config/env';
import { openSecret, sealSecret } from '../lib/crypto';
import { LoginChallenge, Merchant, Session, User, UserIdentity } from '../models';
import { CHALLENGE_MS, type ClientCtx, finishSignIn, type SignedIn } from './auth.service';
import { createAccount } from './signup.service';
import type { OAuthStartInput } from '../validators/auth';

export type Provider = 'google' | 'microsoft';
export const PROVIDERS: readonly Provider[] = ['google', 'microsoft'];
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export class OAuthError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  issuer: string;
}

function configFor(p: Provider): ProviderConfig | null {
  const e = process.env;
  if (p === 'google') {
    return e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
      ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET, issuer: e.GOOGLE_ISSUER ?? 'https://accounts.google.com' }
      : null;
  }
  return e.MICROSOFT_CLIENT_ID && e.MICROSOFT_CLIENT_SECRET
    ? {
        clientId: e.MICROSOFT_CLIENT_ID,
        clientSecret: e.MICROSOFT_CLIENT_SECRET,
        issuer: e.MICROSOFT_ISSUER ?? `https://login.microsoftonline.com/${e.MICROSOFT_TENANT ?? 'common'}/v2.0`,
      }
    : null;
}

export const isConfigured = (p: Provider) => configFor(p) !== null;
export const providerConfig = configFor;

const redirectUri = (p: Provider) => `${apiBaseUrl()}/api/auth/oauth/${p}/callback`;

const issuers = new Map<string, Promise<Issuer>>();
export function discover(url: string) {
  let found = issuers.get(url);
  if (!found) {
    found = Issuer.discover(url);
    issuers.set(url, found);
    found.catch(() => issuers.delete(url));
  }
  return found;
}

const clientFor = (issuer: Issuer, cfg: ProviderConfig, p: Provider): Client =>
  new issuer.Client({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uris: [redirectUri(p)],
    response_types: ['code'],
  });

export type FlowIntent =
  | { mode: 'signup'; signup: OAuthStartInput }
  | { mode: 'signin' }
  | { mode: 'link'; userId: string; sessionId: string };

type FlowState = FlowIntent & {
  provider: Provider;
  state: string;
  nonce: string;
  verifier: string;
  exp: number;
};

export const apiBaseUrl = () => process.env.API_BASE_URL ?? `http://localhost:${env.PORT}`;

export async function startOAuth(p: Provider, intent: FlowIntent) {
  const cfg = configFor(p);
  if (!cfg) return null;
  const client = clientFor(await discover(cfg.issuer), cfg, p);

  const flow: FlowState = {
    ...intent,
    provider: p,
    state: generators.state(),
    nonce: generators.nonce(),
    verifier: generators.codeVerifier(),
    exp: Date.now() + OAUTH_STATE_TTL_MS,
  };
  const url = client.authorizationUrl({
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: generators.codeChallenge(flow.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { url, cookie: sealSecret(JSON.stringify(flow)) };
}

function unseal(cookie: string | undefined, p: Provider): FlowState {
  if (!cookie) throw new OAuthError('invalid_state');
  try {
    const flow = JSON.parse(openSecret(cookie)) as Record<string, unknown>;
    if (flow.provider !== p || typeof flow.exp !== 'number' || flow.exp < Date.now()) throw new Error('stale');
    return { mode: 'signup', ...flow } as FlowState;
  } catch {
    throw new OAuthError('invalid_state');
  }
}

export function flowModeOf(cookie: string | undefined): FlowIntent['mode'] {
  try {
    const flow = JSON.parse(openSecret(cookie ?? '')) as { mode?: FlowIntent['mode'] };
    return flow.mode ?? 'signup';
  } catch {
    return 'signup';
  }
}

const LINK_TICKET_TTL_MS = 60 * 1000;

export const createLinkTicket = (p: Provider, userId: string, sessionId: string) =>
  sealSecret(JSON.stringify({ p, u: userId, s: sessionId, exp: Date.now() + LINK_TICKET_TTL_MS }));

export async function openLinkTicket(p: Provider, ticket: string | undefined) {
  let t: { p: string; u: string; s: string; exp: number };
  try {
    t = JSON.parse(openSecret(ticket ?? ''));
  } catch {
    throw new OAuthError('invalid_state');
  }
  if (t.p !== p || typeof t.exp !== 'number' || t.exp < Date.now()) throw new OAuthError('invalid_state');
  const session = await Session.findOne({ _id: t.s, userId: t.u, revokedAt: null }).lean();
  if (!session) throw new OAuthError('session_ended');
  return { userId: t.u, sessionId: t.s };
}

const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function exchange(p: Provider, cfg: ProviderConfig, flow: FlowState, params: Record<string, string>) {
  const issuer = await discover(cfg.issuer);
  const client = clientFor(issuer, cfg, p);
  const checks = { state: flow.state, nonce: flow.nonce, code_verifier: flow.verifier };

  const issuerUrl = String(issuer.metadata.issuer);
  if (!issuerUrl.includes('{tenantid}')) {
    return (await client.callback(redirectUri(p), params, checks)).claims();
  }

  const tokenSet = await client.grant({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: redirectUri(p),
    code_verifier: flow.verifier,
  });
  const idToken = tokenSet.id_token;
  if (!idToken) throw new OAuthError('oauth_failed');
  const tid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).tid;
  if (typeof tid !== 'string' || !GUID.test(tid)) throw new OAuthError('oauth_failed');
  const tenantIssuer = new Issuer({ ...issuer.metadata, issuer: issuerUrl.replace('{tenantid}', tid) });
  await (clientFor(tenantIssuer, cfg, p) as unknown as {
    validateIdToken(t: unknown, nonce: string, returnedBy: string): Promise<unknown>;
  }).validateIdToken(tokenSet, flow.nonce, 'token');
  return tokenSet.claims();
}

function emailIsVerified(p: Provider, c: Record<string, unknown>): boolean {
  if (c.email_verified === true || c.email_verified === 'true') return true;
  if (p !== 'microsoft') return false;
  if (c.xms_edov === true || c.xms_edov === 1 || c.xms_edov === '1') return true;
  return c.tid === MS_CONSUMER_TENANT;
}

export type OAuthOutcome =
  | ({ kind: 'signed_in'; created: boolean; merchant: Merchant | null } & SignedIn)
  | { kind: 'challenge'; challengeId: string }
  | { kind: 'linked'; user: User; provider: Provider; email: string | null };

export async function completeOAuth(
  p: Provider,
  cookie: string | undefined,
  query: Record<string, string | undefined>,
  ctx: ClientCtx,
  requestId: string | null,
): Promise<OAuthOutcome> {
  const cfg = configFor(p);
  if (!cfg) throw new OAuthError('provider_not_configured');
  const flow = unseal(cookie, p);
  if (query.error) throw new OAuthError('oauth_denied');
  if (!query.state || query.state !== flow.state || !query.code) throw new OAuthError('invalid_state');

  let claims: Record<string, unknown>;
  try {
    claims = (await exchange(p, cfg, flow, { code: query.code, state: query.state })) as Record<string, unknown>;
  } catch (err) {
    if (err instanceof OAuthError) throw err;
    throw new OAuthError('oauth_failed');
  }

  const subject = typeof claims.sub === 'string' ? claims.sub.slice(0, 255) : '';
  if (!subject) throw new OAuthError('oauth_failed');
  const rawEmail = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';

  if (flow.mode === 'link') return linkIdentity(p, flow.userId, flow.sessionId, subject, rawEmail || null);

  const linked = await UserIdentity.findOne({ provider: p, subject }).lean();
  if (linked) return signInLinked(linked.userId, ctx);
  if (flow.mode === 'signin') throw new OAuthError('no_account');

  const email = rawEmail;
  if (!email || !emailIsVerified(p, claims)) throw new OAuthError('email_not_verified');
  if (await User.findOne({ email }).lean()) throw new OAuthError('account_exists');

  const name = (typeof claims.name === 'string' && claims.name.trim()) || email.split('@')[0];
  const { user, merchant } = await createAccount(
    {
      name: name.slice(0, 100),
      email,
      passwordHash: null,
      avatarUrl: typeof claims.picture === 'string' ? claims.picture.slice(0, 255) : null,
      companyName: flow.signup.companyName,
      companySize: flow.signup.companySize,
      country: flow.signup.country,
      via: p,
      identity: { provider: p, subject, email },
    },
    requestId,
  );
  return { kind: 'signed_in', created: true, merchant, ...(await finishSignIn(user, ctx, false, null)) };
}

async function signInLinked(userId: string, ctx: ClientCtx): Promise<OAuthOutcome> {
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw new OAuthError('account_disabled');
  if (user.twoFactorOn) {
    const challenge = await LoginChallenge.create({ userId: user.id, expiresAt: new Date(Date.now() + CHALLENGE_MS), remember: false });
    return { kind: 'challenge', challengeId: challenge.id };
  }
  return { kind: 'signed_in', created: false, merchant: null, ...(await finishSignIn(user, ctx, false, null)) };
}

async function linkIdentity(p: Provider, userId: string, sessionId: string, subject: string, email: string | null): Promise<OAuthOutcome> {
  const session = await Session.findOne({ _id: sessionId, userId, revokedAt: null }).lean();
  const user = session ? await User.findById(userId) : null;
  if (!session || !user || !user.isActive) throw new OAuthError('session_ended');

  const taken = await UserIdentity.findOne({ provider: p, subject }).lean();
  if (taken && taken.userId !== userId) throw new OAuthError('identity_in_use');
  if (taken) return { kind: 'linked', user, provider: p, email };
  if (await UserIdentity.findOne({ userId, provider: p }).lean()) throw new OAuthError('already_linked');

  try {
    await UserIdentity.create({ userId, provider: p, subject, email });
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) throw new OAuthError('identity_in_use');
    throw err;
  }
  return { kind: 'linked', user, provider: p, email };
}
