import crypto from 'crypto';
import http from 'http';
import jwt from 'jsonwebtoken';

export interface FakeIdentity {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  tid?: string; // Microsoft tenant id
  xms_edov?: boolean;
}

interface IssuedCode {
  identity: FakeIdentity;
  nonce: string;
  challenge: string;
  clientId: string;
  redirectUri: string;
  used: boolean;
}

/**
 * A tiny OpenID Provider: discovery, authorize, token and JWKS endpoints, signing real RS256 ID tokens.
 * `templatedIssuer` mimics Microsoft's multi-tenant metadata (issuer contains "{tenantid}", and each
 * ID token carries the signer's real tenant in `iss`).
 */
export async function startFakeOidc(opts: { templatedIssuer?: boolean } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig', alg: 'RS256' };
  const codes = new Map<string, IssuedCode>();
  const state = {
    identity: { sub: 'sub-1' } as FakeIdentity,
    tokenRequests: 0,
    misbehave: null as null | 'signature' | 'nonce' | 'audience',
  };
  const otherKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname.endsWith('/.well-known/openid-configuration')) {
      return json(200, {
        issuer: opts.templatedIssuer ? `${base}/{tenantid}/v2.0` : base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        jwks_uri: `${base}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });

    // The "browser" step: the user has signed in at the provider as state.identity.
    if (url.pathname === '/authorize') {
      const code = crypto.randomBytes(16).toString('hex');
      const redirectUri = url.searchParams.get('redirect_uri')!;
      codes.set(code, {
        identity: state.identity,
        nonce: url.searchParams.get('nonce')!,
        challenge: url.searchParams.get('code_challenge')!,
        clientId: url.searchParams.get('client_id')!,
        redirectUri,
        used: false,
      });
      const back = new URL(redirectUri);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state')!);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }

    if (url.pathname === '/token' && req.method === 'POST') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        state.tokenRequests++;
        const form = new URLSearchParams(body);
        const issued = codes.get(form.get('code') ?? '');
        if (!issued || issued.used) return json(400, { error: 'invalid_grant' });
        issued.used = true; // authorization codes are single use
        const verifier = form.get('code_verifier') ?? '';
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        if (challenge !== issued.challenge) return json(400, { error: 'invalid_grant', error_description: 'PKCE' });

        const { identity } = issued;
        const iss = opts.templatedIssuer ? `${base}/${identity.tid}/v2.0` : base;
        const idToken = jwt.sign(
          { ...identity, nonce: state.misbehave === 'nonce' ? 'forged-nonce' : issued.nonce },
          state.misbehave === 'signature' ? otherKey : privateKey, // 'signature': signed by a key not in the JWKS
          { algorithm: 'RS256', keyid: 'test-key', issuer: iss, audience: state.misbehave === 'audience' ? 'someone-elses-client' : issued.clientId, expiresIn: 300 },
        );
        return json(200, { access_token: 'at-' + crypto.randomBytes(8).toString('hex'), token_type: 'Bearer', expires_in: 3600, id_token: idToken });
      });
      return;
    }
    json(404, { error: 'not_found' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  return {
    base,
    /** Who "signs in" at the provider for the next authorize call. */
    setIdentity: (identity: FakeIdentity) => { state.identity = identity; },
    /** Make the next ID tokens invalid in one specific way. */
    misbehave: (m: 'signature' | 'nonce' | 'audience' | null) => { state.misbehave = m; },
    get tokenRequests() { return state.tokenRequests; },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
