import 'dotenv/config';
import { z } from 'zod';

// `KEY=` in .env means "not set".
const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  TOKEN_ENC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'TOKEN_ENC_KEY must be 64 hex chars (32 bytes)'),
  LOG_LEVEL: z.string().default('info'),
  // The refresh cookie is Secure unless this is "false". Only for local development on a plain-http
  // host that browsers don't treat as secure (anything but localhost); refused in production.
  COOKIE_SECURE: z.enum(['true', 'false']).default('true'),
  // SameSite policy for the refresh cookie. Keep "strict" for same-origin; use "none" (with COOKIE_SECURE=true)
  // when frontend and backend are deployed on different domains (e.g. separate *.vercel.app projects).
  COOKIE_SAMESITE: z.preprocess(emptyToUndefined, z.enum(['strict', 'lax', 'none']).default('strict')),
  // Number of reverse proxies in front of the API (Nginx = 1). 0 = none (default, local development).
  // Needed behind a proxy so req.ip, the rate limits and the audit IPs use the real client address.
  TRUST_PROXY: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(5).default(0)),
  // Where new support tickets are e-mailed.
  SUPPORT_EMAIL: z.preprocess(emptyToUndefined, z.email().default('support@spendwise.example')),
  // E-mail (sign-up code, password reset, invites). Either one SMTP_URL (smtps://user:pass@host)
  // or SMTP_HOST + PORT/USER/PASS. Neither set: development prints mail to the console, production refuses.
  SMTP_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_HOST: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(587)),
  // true = implicit TLS (port 465). false = STARTTLS upgrade on 587.
  SMTP_SECURE: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  SMTP_USER: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_PASS: z.preprocess(emptyToUndefined, z.string().optional()),
  MAIL_FROM: z.preprocess(emptyToUndefined, z.string().default('SpendWise <no-reply@spendwise.local>')),
  // Folder of help articles (*.md with front matter). Default: <cwd>/content/help.
  HELP_CONTENT_DIR: z.preprocess(emptyToUndefined, z.string().optional()),

  // Ask SpendWise. Gemini answers first, Groq if Gemini fails; with neither key set (or both down)
  // a keyword router answers from the same read-only tools.
  GEMINI_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  GEMINI_MODEL: z.preprocess(emptyToUndefined, z.string().default('gemini-3.5-flash-lite')),
  GEMINI_BASE_URL: z.preprocess(emptyToUndefined, z.url().default('https://generativelanguage.googleapis.com')),
  GROQ_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  GROQ_MODEL: z.preprocess(emptyToUndefined, z.string().default('qwen/qwen3.8-27b')),
  GROQ_BASE_URL: z.preprocess(emptyToUndefined, z.url().default('https://api.groq.com')),
  // Give up on a model after this long without a byte (first token or between chunks).
  LLM_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(100).default(8000)),
  AI_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1000).max(30000).default(8000)),
  // Contract reading: "off" keeps contract text away from hosted models (pattern matching only).
  AI_CONTRACTS: z.preprocess(emptyToUndefined, z.enum(['on', 'off']).default('on')),
  // Scanned contracts (OCR): folder holding eng.traineddata. Empty = download it once from the internet.
  TESSERACT_LANG_PATH: z.preprocess(emptyToUndefined, z.string().optional()),

  // API encryption (AES-256-GCM over an ECDH P-256 session; see docs/api-encryption.md).
  // DISABLED (default) changes nothing. OPTIONAL decrypts requests that are encrypted. REQUIRED also refuses plain ones.
  ENC_POLICY: z.preprocess(emptyToUndefined, z.enum(['DISABLED', 'OPTIONAL', 'REQUIRED']).default('DISABLED')),
  // With ENC_POLICY=OPTIONAL: path prefixes (comma-separated) that must be encrypted, e.g. /api/people,/api/contracts
  ENC_REQUIRED_PREFIXES: z.preprocess(emptyToUndefined, z.string().optional()),
  // Server key ring, JSON: {"key-001":"<base64 32-byte P-256 private key>"}. Make one with: npm run enc:keygen
  ENC_KEYS: z.preprocess(emptyToUndefined, z.string().optional()),
  // The key new sessions use (default: the last one in ENC_KEYS). Keep retired keys in ENC_KEYS until their sessions expire.
  ENC_ACTIVE_KEY_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  ENC_SESSION_TTL_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(60).max(86400).default(1800)),
  // Sessions made before sign-in (login, sign-up, password reset) live this long.
  ENC_ANON_TTL_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(60).max(3600).default(900)),
  ENC_MAX_SKEW_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(5).max(900).default(120)),
  // POST /api/security/encrypt and /decrypt. Default: on outside production, off in production.
  ENC_UTILITY_API: z.preprocess(emptyToUndefined, z.enum(['on', 'off']).optional()),
});

export const env = schema.parse(process.env);

/** First origin from WEB_ORIGIN (which may be a comma-separated list for CORS), with trailing slashes trimmed. */
export const primaryWebOrigin = () => env.WEB_ORIGIN.split(',')[0]!.trim().replace(/\/+$/, '');
