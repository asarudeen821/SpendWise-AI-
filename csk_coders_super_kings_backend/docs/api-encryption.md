# API encryption (AES-256-GCM)

Application-level encryption of API requests and responses, on top of HTTPS. **Off by default**: with
`ENC_POLICY=DISABLED` (the default) nothing in the API changes.

## How it works

1. After sign-in the browser makes an ECDH P-256 key pair (private half non-extractable, in memory only) and
   `POST /api/security/session` with its public key (JWT required).
2. Both sides derive keys with ECDH + HKDF-SHA256 (salt = session id): one AES-256 key per direction
   (`request`, `response`) and one for the utility API. The server never stores a key: the session row holds the
   server key id and the client's *public* key, and any instance can re-derive the keys from the key ring.
3. **Wire format.** An encrypted request body is exactly `{ "req": "<base64>" }` and the answer is exactly `{ "res": "<base64>" }`.
   The base64 is one buffer, `IV (12 bytes) + AUTH_TAG (16 bytes) + ENCRYPTED_DATA`, AES-256-GCM with a fresh random IV every time.
   Nothing else (version, algorithm, key id, IV, tag) is a separate JSON field. The session id travels in the `X-Enc-Session`
   header (it only names a session; it is not a secret). The encrypted data of a request is `{ rid, ts, body, query }`: the request id
   and timestamp are *inside* it, so the GCM tag authenticates them. The AAD (never sent) binds
   `version, keyId, sessionId, direction, METHOD, path, requestId, X-Merchant-Id`, so a message cannot be moved to another route,
   company, session or direction (on responses `requestId` is the request's own id).
4. The server checks, in order: the string (base64, long enough, `req` is the only property), the session (live; anonymous, or this user's with their valid JWT), the GCM tag,
   then (errors from here on are encrypted) the time window (`ENC_MAX_SKEW_SECONDS`), then claims the `rid` with one atomic
   `INSERT ... ON CONFLICT DO NOTHING` (replay protection shared by all instances; table `encryption_request_ids`).
5. The decrypted body/query replace `req.body` / `req.query`; controllers, validators, `auth`, `tenant` (RLS) and role checks
   run unchanged. JSON answers to encrypted requests, errors included, come back as `{ res }` (`X-Enc: 1`, `Cache-Control: no-store`); the HTTP
   status stays plain. Failures before a session is proven (bad string, unknown / ended session, bad token) are a minimal plain `{ error: { code, message } }`. Files, streams and other non-JSON answers are never touched.
6. `GET` / `DELETE`: they have no body, so the same base64 string goes in the `X-Enc-Req` header (it holds the query string too), so the
   URL holds only the path.

**Sign-in, sign-up and password reset are encrypted too.** Before anyone is signed in the browser uses an *anonymous* session
(`POST /api/security/session` with no token; stored with `user_id` NULL, lives `ENC_ANON_TTL_SECONDS`, default 900, ignores any token).
After sign-in it makes a second, user-bound session. A user-bound session only works with that user's valid JWT.

Never encrypted (the browser opens them itself, or they are the encryption endpoints): `/api/health`, `/api/security/*`,
`/api/auth/oauth/*` (provider redirects), `/api/contract-files`, `/api/execution-files`, `/api/integrations/oauth`, `/api/dev`,
and multipart uploads (files cannot go in the encrypted string). The list is published at
`GET /api/security/keys` (`excludedPrefixes`), so the web app never drifts from the server.

## Settings (server `.env`)

| Variable | Meaning |
|---|---|
| `ENC_POLICY` | `DISABLED` (default), `OPTIONAL` (decrypt marked requests), `REQUIRED` (also refuse plain ones, signed in or not: `428 ENCRYPTION_REQUIRED`) |
| `ENC_REQUIRED_PREFIXES` | With `OPTIONAL`: paths that must be encrypted, e.g. `/api/people,/api/contracts` |
| `ENC_KEYS` | Key ring JSON `{"key-001":"<base64 32-byte P-256 private key>"}`: `npm run enc:keygen` makes one. Keep it in the environment / a secrets manager, never in git or the database |
| `ENC_ACTIVE_KEY_ID` | Key new sessions use (default: the last in `ENC_KEYS`) |
| `ENC_SESSION_TTL_SECONDS` | Signed-in session lifetime, default 1800 |
| `ENC_ANON_TTL_SECONDS` | Anonymous (pre-sign-in) session lifetime, default 900 |
| `ENC_MAX_SKEW_SECONDS` | Allowed clock difference, default 120 |
| `ENC_UTILITY_API` | `on` / `off` for `/api/security/encrypt` and `/decrypt`; default on outside production, off in production |

Web app (`.env`): `VITE_ENCRYPTION=on`. Off by default. Requires HTTPS (or localhost): Web Crypto needs a secure context.
If the server has encryption off, or the browser cannot do it, the app sends plain requests as before.

## Endpoints (`/api/security`)

| | |
|---|---|
| `GET /keys` | public; `{ enabled, policy, activeKeyId, keys[], excludedPrefixes, serverTime, ... }` |
| `POST /session` | optional JWT; `{ clientPublicKey, merchantId? }` -> `201 { sessionId, keyId, serverPublicKey, expiresAt, serverTime }`. No token = anonymous session. `merchantId` (signed in only) pins the session to a company you belong to |
| `DELETE /session/:id` | JWT; ends your session |
| `POST /encrypt` | JWT; `{ sessionId, data }` -> `{ res: "<base64>" }`, under *your* session. Development tool |
| `POST /decrypt` | JWT; `{ sessionId, req: "<base64>" }` -> `{ data }`. Opens only strings of your own live session; everything else is `401 ENC_SESSION_EXPIRED` / `400 ENCRYPTION_FAILED` |

Errors never say which part failed: `ENCRYPTION_FAILED` (bad/tampered), `ENC_SESSION_EXPIRED` (401; the client makes a new session
and resends), `ENC_CLOCK_SKEW` (400; carries `fields.serverTime`, the client corrects its clock and resends), `REPLAYED_REQUEST` (409),
`ENCRYPTION_REQUIRED` (428). `ENC_CLOCK_SKEW` and `REPLAYED_REQUEST` arrive inside `{ res }` (decrypt to read them).

## Key rotation

1. `npm run enc:keygen key-002`, add it to `ENC_KEYS` next to the old key, set `ENC_ACTIVE_KEY_ID=key-002`, restart.
2. New sessions use `key-002`; old sessions keep working with `key-001` until they expire.
3. After `ENC_SESSION_TTL_SECONDS`, remove `key-001`. Any session still using it gets `ENC_SESSION_EXPIRED` and renews itself.

## Roll-out

1. Deploy with `ENC_POLICY=DISABLED` and run the migration `npm run db:migrate` (adds `encryption_sessions`,
   `encryption_request_ids`). If the app connects with a restricted `DB_RUNTIME_USER`, grant it access to both tables.
2. Set `ENC_KEYS`, then `ENC_POLICY=OPTIONAL`, and `VITE_ENCRYPTION=on` for the web build. Nothing breaks: plain clients still work.
3. Check the logs, then `ENC_REQUIRED_PREFIXES=/api/people,...` and finally `ENC_POLICY=REQUIRED`.
   **Breaking at REQUIRED:** anything that does not speak the protocol (curl, Postman, scripts) gets 428.
4. Behind a reverse proxy that rewrites the path prefix, the path the server sees must equal the one the browser used (the path is in the AAD).

## What this does and does not protect

It protects traffic from anything that can read TLS-terminated data (proxies, load balancers, logs, captured traffic) and makes
tampering and replay detectable. It does **not** protect against XSS or a compromised browser: the key lives in page memory. Keep
the CSP / XSS defences. `ENC_KEYS` is a secret; whoever holds it can read sessions' traffic.

## Tests

* `npx jest -c jest.unit.config.js`: crypto service, key agreement and the middleware end to end, no database needed.
* `npm test`: also `src/tests/encryption.test.ts` (sessions, replay, expiry, revocation, cross-user / cross-company, utility API, a failed transaction), which needs the test database.
* Web app: `src/security/encryption.test.ts` checks the Web Crypto client against a server written with `node:crypto`.

## Postman

`docs/postman-encryption.json`: keys -> session -> encrypt -> decrypt -> end session. Set `accessToken` (from sign-in) first. The
utility API encrypts and decrypts for you on the server, so Postman does not need to do any cryptography.
