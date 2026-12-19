import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { AppError } from '../lib/errors';

// Off under test unless a test turns it on (ENABLE_RATE_LIMIT=true at request time).
const skip = () => env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT !== 'true';
const handler = (_req: unknown, _res: unknown, next: (e: unknown) => void) =>
  next(new AppError(429, 'RATE_LIMITED', 'Too many tries'));

const perMinute = (limit: number) =>
  rateLimit({ windowMs: 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false, skip, handler });

/** POST /api/auth/login: 10 per minute per IP. */
export const loginLimiter = perMinute(10);

/** POST /api/auth/signup and the OAuth start: each sends mail / hits a provider. */
export const signupLimiter = perMinute(10);

/** /api/security/*: key list, handshake and the encrypt / decrypt utility, 30 per minute per IP. */
export const encryptionLimiter = perMinute(30);

/** refresh, logout, 2FA and verify-email. */
export const authLimiter = perMinute(30);

/**
 * Changing the password, turning 2FA off and new backup codes: 10 per 15 minutes per user, so a
 * stolen access token can't be used to guess the current password. Runs after auth.
 */
export const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `sensitive:${req.user.id}`,
  skip,
  handler,
});

/** POST /api/assistant/ask: 30 questions per user per hour (each one may call a paid model). Runs after auth. */
export const assistantLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `assistant:${req.user.id}`,
  skip,
  handler: (_req, _res, next) =>
    next(new AppError(429, 'RATE_LIMITED', "You've asked 30 questions this hour. Try again later.")),
});

/**
 * POST /api/support/tickets: 5 per hour per signed-in user (not per IP, so people behind one
 * office NAT don't block each other). Runs after auth and before the upload is read.
 */
export const supportTicketLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `support:${req.user.id}`,
  skip,
  handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many support requests. Try again in an hour.')),
});

/** Read a contract with AI: 20 readings per user per hour (each one may call a paid model). Runs after auth. */
export const extractLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `extract:${req.user.id}`,
  skip,
  handler,
});

/**
 * POST /api/auth/forgot: 3 requests an hour per email address, whether or not it has an account (so the
 * 429 never says which emails exist). Runs after validation, so the email is known and lower-cased.
 * The 60-second resend cooldown and the per-IP limit stay as they were.
 */
export const forgotEmailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `forgot:${String((req.valid.body as { email: string }).email).trim().toLowerCase()}`,
  skip,
  handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests for this email. Try again in an hour.')),
});
