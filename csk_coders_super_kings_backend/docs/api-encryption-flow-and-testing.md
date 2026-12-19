# API Encryption: Flow and Test Guide

Companion to [api-encryption.md](api-encryption.md) (settings, endpoints, roll-out). This file explains **how a request
travels** and **how to test every case**.

---

## 1. The big picture

```
 Browser (React)                                   Express API                         Postgres
 ───────────────                                   ───────────                         ────────
 src/api/api.ts  send()
   └─ secureFetch ──(HTTPS)──►  requestId (helmet, cors, express.json)
                                  │
                                  ▼
                       /api/security/*  ◄── key list, handshake, utility (never decrypted)
                                  │
                                  ▼
                       requestDecryption  ── session lookup, replay claim ──────────►  encryption_sessions
                                  │                                                   encryption_request_ids
                                  ▼
                       responseEncryption (wraps res.json)
                                  │
                                  ▼
                  auth → tenant (RLS) → requireRole → validate → controller   (UNCHANGED)
                                  │
                                  ▼
                       res.json(answer) ─► { "res": "<base64>" }, X-Enc: 1, no-store
 secureFetch decrypts ◄─────────────────────────────────────────────────────
   └─ returns a normal Response, so parse() / ApiError / 401-refresh work as before
```

Nothing after `requestDecryption` knows encryption exists: controllers see a normal `req.body` / `req.query`.

---

## 2. Flow A: policy and switches (what decides whether anything is encrypted)

```
request arrives at requestDecryption
  │
  ├─ path in the excluded list (/api/health, /api/security, /api/auth/oauth, *-files, ...)? ──► pass through, untouched
  │
  ├─ no X-Enc-Session header (plain request)
  │     ├─ ENC_POLICY=REQUIRED (or path in ENC_REQUIRED_PREFIXES), with or without a token,
  │     │     and not a multipart upload ─────────────────────────────► 428 ENCRYPTION_REQUIRED
  │     └─ otherwise ───────────────────────────────────────────────► pass through (default behaviour today)
  │
  └─ X-Enc-Session header present (encrypted request)
        ├─ ENC_POLICY=DISABLED ─────────────────────────────────────► 400 ENCRYPTION_DISABLED
        └─ otherwise ───────────────────────────────────────────────► Flow C (decrypt)
```

With the shipped default (`ENC_POLICY=DISABLED`) every normal request takes the second branch and passes through, so
behaviour is unchanged.

---

## 3. Flow B: starting an encryption session (handshake)

Two kinds: **anonymous** (no token: sign-in, sign-up, password reset; `user_id` NULL, 15 min, any token ignored) and
**user** (with the JWT; 30 min; only usable with that user's valid JWT). The browser keeps one of each; login / refresh calls
always use the anonymous one, so a stale token cannot break them.

```
Browser                                            API
  │ GET /api/security/keys  (public)                │
  │ ◄──── { enabled, policy, excludedPrefixes, serverTime }   (once per page load; enabled=false → plain requests)
  │
  │ make ECDH P-256 key pair (private half non-extractable, memory only)
  │ POST /api/security/session   Authorization: Bearer <JWT>
  │       { clientPublicKey }  ────────────────────►│ JWT valid? ── no → 401
  │                                                 │ ENC_POLICY on and keys configured? ── no → 503
  │                                                 │ public key a real P-256 point? ── no → 400
  │                                                 │ transaction: INSERT session (key_id, client PUBLIC key, expires_at)
  │                                                 │              revoke this user's oldest sessions beyond 10
  │ ◄──── 201 { sessionId, keyId, serverPublicKey, expiresAt, serverTime }
  │
  │ shared = ECDH(client private, server public)          shared = ECDH(server private, client public)   (same value)
  │ keys   = HKDF-SHA256(shared, salt = sessionId, info = "spendwise-enc-v1|request" | "|response" | "|utility")
  ▼                                                       ▼
  AES-256 keys (non-extractable CryptoKeys)               re-derived on demand by ANY instance; never stored
```

Parallel requests that start together share **one** handshake.

---

## 4. Flow C: one encrypted request

The wire format is deliberately tiny: request `{ "req": "<base64>" }`, answer `{ "res": "<base64>" }`; the base64 is
`IV(12) + AUTH_TAG(16) + ENCRYPTED_DATA`. The session id is in the `X-Enc-Session` header.

```
Browser (secureFetch)                                 API (requestDecryption → ... → responseEncryption)
  requestId = uuid, timestamp = server-corrected now
  plain = { rid, ts, body, query }           (rid and ts are INSIDE the encrypted data: the tag authenticates them)
  AAD = version, keyId, sessionId, "req", METHOD, path, "", X-Merchant-Id       (never sent)
  req = base64( IV + AES-256-GCM(plain, requestKey, AAD) tag + data )
  POST/PUT/PATCH: body = { "req": req }       ─────►  1  string valid base64, long enough, "req" is the only property?   no → 400 ENCRYPTION_FAILED
  GET/DELETE:     header X-Enc-Req: req               2  session id is a UUID, session live, key in the key ring?         no → 401 ENC_SESSION_EXPIRED
                  (URL has the path only)             3  user session: that user's valid JWT?                            no → 401
                  + header X-Enc-Session: <id>        4  session pinned to a company? header matches?                    no → 403
                                                      5  GCM tag + AAD verify, content is { rid, ts, ... }?              no → 400 ENCRYPTION_FAILED
                                                         ── from here the session is proven: errors are encrypted too ──
                                                      6  |now − ts| ≤ ENC_MAX_SKEW_SECONDS?                             no → 400 ENC_CLOCK_SKEW (+ serverTime)
                                                      7  claim rid (INSERT ON CONFLICT)?                               taken → 409 REPLAYED_REQUEST
                                                      8  req.body = plain.body, req.query = parse(plain.query)
                                                         ↓
                                                         auth → tenant → requireRole → validate → controller
                                                         ↓
                                                      9  res.json(answer or error) is wrapped:
                                          ◄─────         { "res": base64( IV + tag + AES-256-GCM(answer, responseKey, AAD "res" + rid) ) }
  X-Enc: 1 → decrypt with the same AAD                   headers X-Enc: 1, Cache-Control: no-store; status code unchanged
  return plain Response to parse()
```

Steps 1–7 run **before** any controller work, and step 7 only happens for a request that already proved it holds the key,
so strangers cannot fill the replay table.

Self-healing on the browser:

| Server says | Browser does |
|---|---|
| `401 ENC_SESSION_EXPIRED` (plain) | forget the session, new handshake, resend with a **new** request id (once) |
| `400 ENC_CLOCK_SKEW` (inside `{ res }`) | decrypt it, set the clock offset from `fields.serverTime`, resend (once) |
| `401` from an expired JWT | normal token refresh in `api.ts`, then the request goes out encrypted again |
| handshake impossible (503, network) | send that request plain (a `REQUIRED` server will then answer 428) |

---

## 5. Flow D: utility API (encrypt / decrypt a value)

```
POST /api/security/encrypt  { sessionId, data }  ──► JWT → ENC_UTILITY_API on? (else 404) → session is mine & live? (else 401)
                                                      → { res: "<base64>" } under the session's *utility* key
POST /api/security/decrypt  { sessionId, req }   ──► same checks → { data }   (tag mismatch → 400 ENCRYPTION_FAILED)
```

It uses its own key (not the request/response keys), so it can never be used to forge or open real API traffic.

---

## 6. Flow E: key rotation

```
1. add key-002 to ENC_KEYS, set ENC_ACTIVE_KEY_ID=key-002, restart      new sessions → key-002; old sessions keep key-001
2. wait ENC_SESSION_TTL_SECONDS (default 30 min)
3. remove key-001                                                       any leftover session → ENC_SESSION_EXPIRED → browser renews
```

---

## 7. Test cases

Legend: **Auto** = covered by an automated test. **Smoke** = `scripts/enc-smoke.ts`. **Manual** = steps below.

| # | Case | Expected | How |
|---|---|---|---|
| 1 | Default behaviour unchanged | Plain request works, no `X-Enc` header | Auto (`encryption.test.ts` "policy DISABLED"); Manual §8.1 |
| 2 | Valid encrypted request | `200`, body decrypts to the normal answer | Auto + Smoke |
| 3 | Valid encrypted response | body is exactly `{ res }`, `X-Enc: 1`, `Cache-Control: no-store`, nothing readable | Auto + Smoke |
| 4 | Handshake without JWT | `401` | Auto; Manual §8.2 |
| 5 | Handshake with a bad public key | `400` | Auto |
| 6 | Wrong key (other session's key) | `400 ENCRYPTION_FAILED` | Auto (unit) |
| 7 | Modified IV | `400 ENCRYPTION_FAILED` | Auto + Smoke |
| 8 | Modified auth tag | `400 ENCRYPTION_FAILED` | Auto + Smoke |
| 9 | Modified encrypted data | `400 ENCRYPTION_FAILED` | Auto + Smoke |
| 10 | Request made for another route | `400 ENCRYPTION_FAILED` | Auto + Smoke |
| 11 | `X-Merchant-Id` swapped after encrypting | `400` (tag no longer matches) | Auto |
| 12 | Expired session | `401 ENC_SESSION_EXPIRED` | Auto |
| 13 | Revoked session (`DELETE /session/:id`) | `401 ENC_SESSION_EXPIRED` | Auto + Smoke |
| 14 | Replay (same request id twice) | second is `409 REPLAYED_REQUEST` (encrypted) | Auto + Smoke |
| 15 | Replay under concurrency (4 identical in parallel) | exactly one `200` | Auto |
| 16 | Many different parallel requests | all `200` | Auto (API and web client) |
| 17 | Stale timestamp | `400 ENC_CLOCK_SKEW` (encrypted) with `fields.serverTime` | Auto + Smoke |
| 18 | Extra property next to `req` (e.g. `version`) | `400 ENCRYPTION_FAILED` | Auto + Smoke |
| 19 | Missing `req` / not base64 / content not `{ rid, ts }` | `400 ENCRYPTION_FAILED` | Auto |
| 20 | Invalid JWT on an encrypted request | `401` | Auto |
| 21 | Another user uses my session | `401 ENC_SESSION_EXPIRED`; their `DELETE` is `404` | Auto |
| 22 | Cross-company: not a member | `403` (the app's own tenant check, still in force) | Auto |
| 23 | Session pinned to company A used for B | `403` | Auto |
| 24 | `REQUIRED`: plain request with a token | `428 ENCRYPTION_REQUIRED` | Auto; Manual §8.4 |
| 25 | `REQUIRED`: no token (e.g. login), health, excluded paths | login / any plain call `428`; health `200`; OAuth redirects pass | Auto |
| 25a | Anonymous session: encrypted login works without a token; password not on the wire | decrypted, `401 Invalid email or password` encrypted | Auto + live check (§8.9) |
| 25b | User session without its token / with another user's | `401 ENC_SESSION_EXPIRED` | Auto (unit) |
| 26 | `OPTIONAL` + `ENC_REQUIRED_PREFIXES` | only those prefixes get `428` | Auto |
| 27 | File download / CSV (non-JSON answer) | untouched, no `X-Enc` | Auto (unit) |
| 28 | Multipart upload | plain, never `428` | Manual §8.5 |
| 29 | GET query travels inside the encrypted string (`X-Enc-Req`) | URL has no `?` | Auto (API and web client) |
| 29a | Request is exactly `{ req }`, answer exactly `{ res }` | no other JSON property | Auto + Smoke |
| 29b | Large payload | under the body limit round-trips; over it `413` | Auto |
| 29c | Employee-style create / update (POST, PUT, PATCH with a JSON body) | controller sees the original object | Auto (unit, `echo`); Manual §8.7 |
| 30 | Error answers from the app | encrypted, same status | Auto |
| 31 | Utility round trip | `decrypt(encrypt(x)) == x` | Auto; Manual §8.3 |
| 32 | Utility with tampered tag / other user's session | `400` / `401` | Auto |
| 33 | Utility switched off | `404` | Auto |
| 34 | Database failure during handshake | `500`, no half-created session | Auto |
| 35 | Key rotation | old session still works; after removing the old key → `ENC_SESSION_EXPIRED`, then it renews | Auto (key removed); Manual §8.6 |
| 36 | Web client ↔ Node server agree on the wire format | all pass | Auto (`src/security/encryption.test.ts`) |
| 37 | Session expiry / renewal in the browser | transparent to the user | Manual §8.7 |

### Running the automated tests

```bash
# Backend, no database needed (crypto service, key agreement, the middleware end to end)
cd t024_csk_coders_super_kings_backend
npx jest -c jest.unit.config.js

# Backend, full (needs the LOCAL test database; sessions, replay, tenant, utility API, transactions)
npm test -- encryption

# Web app (Web Crypto client against a server written with node:crypto)
cd ../t024_csk_coders_super_kings_frontend
npx vitest run src/security
```

---

## 8. Manual test steps

Prerequisites: backend running with `ENC_POLICY=OPTIONAL` and `ENC_KEYS` set (`npm run enc:keygen`), a user that can sign in,
and its access token from `POST /api/auth/login` (the `accessToken` field). `BASE=http://localhost:4000`.

### 8.1 Nothing changes by default
Set `ENC_POLICY=DISABLED`, restart. `GET /api/security/keys` → `"enabled": false`. Any normal call (for example
`GET /api/nav/counts` with `Authorization` and `X-Merchant-Id`) works exactly as before and has no `X-Enc` header.

### 8.2 Handshake
```bash
curl -s $BASE/api/security/keys
curl -s -X POST $BASE/api/security/session -H "Content-Type: application/json" \
  -d '{"clientPublicKey":"BEffapQ9JNxNSc2fftny6ZHU/YSI58WLf5cc1aF43W0y5D76ZwCVqTPLXw2eWR2sDWAakAZWDycxGZwHcjjAOxs="}'
#   → 401 (no JWT)
curl -s -X POST $BASE/api/security/session -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"clientPublicKey":"BEffapQ9JNxNSc2fftny6ZHU/YSI58WLf5cc1aF43W0y5D76ZwCVqTPLXw2eWR2sDWAakAZWDycxGZwHcjjAOxs="}'
#   → 201 { sessionId, keyId, serverPublicKey, expiresAt }
```
Check the row: `SELECT id,user_id,key_id,status,expires_at FROM encryption_sessions ORDER BY created_at DESC LIMIT 1;`
(no key column exists: nothing secret is stored).

### 8.3 Utility API (Postman: `docs/postman-encryption.json`)
Run requests 2, 3, 4 in order (set `accessToken` first). Request 3 returns `{ "res": "<base64>" }` (unreadable); request 4
returns `{ "data": { "hello": "world" } }`. Change one character in the base64 of request 4 → `400 ENCRYPTION_FAILED`.
Send request 4 with a different user's token → `401`. Set `ENC_UTILITY_API=off`, restart → both return `404`.

### 8.4 REQUIRED
Set `ENC_POLICY=REQUIRED`, restart. `curl` the same `GET /api/nav/counts` with token → `428 ENCRYPTION_REQUIRED`.
`GET /api/health` still `200`; the same call with no token → `401`. Set back to `OPTIONAL`.

### 8.5 Uploads and downloads
With `VITE_ENCRYPTION=on` and `ENC_POLICY=REQUIRED`: upload a contract in the web app. It succeeds (multipart is sent plain).
Download a CSV template / contract preview: the file is returned as is (no `X-Enc`).

### 8.6 Key rotation
1. Create a session; note `keyId` (say `key-001`).
2. `npm run enc:keygen key-002`; add it to `ENC_KEYS` **next to** key-001; `ENC_ACTIVE_KEY_ID=key-002`; restart.
3. A new handshake returns `keyId: key-002`; the first session still works (run the smoke script with its keys, or use the web app without reloading).
4. Remove key-001, restart. The old session now answers `401 ENC_SESSION_EXPIRED`; the web app renews silently.

### 8.7 In the browser (the real end-to-end check)
1. Backend: `ENC_POLICY=OPTIONAL`, keys set. Web app: `VITE_ENCRYPTION=on`, `VITE_ENABLE_MSW=false`, run `npm run dev`.
2. Sign in, open DevTools → Network. You should see one `POST /api/security/session` (201), then API calls whose
   **request body** is exactly `{ "req": "..." }` (GET: header `X-Enc-Req`, plus header `X-Enc-Session`) and whose **response** is exactly
   `{ "res": "..." }` with header `x-enc: 1`. The pages still show normal data.
3. Search `/api/` URLs: none contains a `?`.
4. Wait for the session to expire (or `UPDATE encryption_sessions SET expires_at = now() WHERE status='ACTIVE'`) and click around: the
   app keeps working; one new `POST /api/security/session` appears.
5. Application tab → Local / Session storage: no key material.
6. Sign-in and sign-up still work (excluded paths).

### 8.9 Encrypted login without a token (anonymous session)
With `ENC_POLICY=REQUIRED`: `curl -X POST $BASE/api/auth/login -H 'Content-Type: application/json' -d '{"email":"a@b.c","password":"x"}'` → `428 ENCRYPTION_REQUIRED`.
In the web app, sign in with DevTools open: `POST /api/security/session` (no `Authorization` header), then `POST /api/auth/login` whose body is an
`{ "req": ... }` (no email or password visible) and whose response has `x-enc: 1`; after sign-in a second `POST /api/security/session` (with the token).

### 8.8 Smoke script (no browser needed)
```bash
BASE=http://localhost:4000 TOKEN=<access jwt> MERCHANT=<company uuid> npx tsx scripts/enc-smoke.ts
```
It performs a real handshake, one valid encrypted GET (checks the headers and decrypts the answer), a replay, the tampering
cases, a stale timestamp, then ends the session and checks it is refused. It prints `PASS` / `FAIL` per case and
exits non-zero on any failure.

---

## 9. Troubleshooting

| Symptom | Likely cause |
|---|---|
| `503 ENCRYPTION_UNAVAILABLE` on handshake | `ENC_POLICY` is `DISABLED`, or `ENC_KEYS` is missing / invalid (check the server log) |
| `400 ENCRYPTION_FAILED` on every request | path differs from the one the browser used (a proxy rewrote the prefix), `X-Merchant-Id` changed, or keys differ between instances |
| `400 ENC_CLOCK_SKEW` repeating | the client did not apply `serverTime` (old build), or the server clock is wrong |
| `401 ENC_SESSION_EXPIRED` repeating | session TTL too short, or the key id is no longer in `ENC_KEYS` |
| `428` for a script / Postman | policy is `REQUIRED`: every plain call is refused, sign-in included. Use `OPTIONAL` for testing, or send encrypted requests |
| Web app sends plain requests | `VITE_ENCRYPTION` not `on`, server `enabled:false`, or the page is not HTTPS / localhost |
| `relation "encryption_sessions" does not exist` | migration `025` not run (`npm run db:migrate`) |
| `permission denied for table encryption_sessions` | grant the restricted `DB_RUNTIME_USER` access to both new tables |
