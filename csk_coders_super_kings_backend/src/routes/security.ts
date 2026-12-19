import { Router } from 'express';
import {
  createSession, decryptBody, decryptValue, deleteSession, encryptBody, encryptValue, getKeys, handshakeBody, sessionParams,
} from '../controllers/encryptionSession.controller';
import type { RequestHandler } from 'express';
import { auth } from '../middleware/auth';
import { encryptionLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';

/** With a Bearer token: the normal `auth` check. Without one: carry on as an anonymous caller (sign-in, sign-up). */
const optionalAuth: RequestHandler = (req, res, next) => (req.header('authorization') ? auth(req, res, next) : next());

/** /api/security: mounted before the encryption layer, so none of these is itself decrypted. */
const router = Router();

router.get('/keys', encryptionLimiter, getKeys);
router.post('/session', encryptionLimiter, optionalAuth, validate({ body: handshakeBody }), createSession);
router.delete('/session/:id', encryptionLimiter, auth, validate({ params: sessionParams }), deleteSession);
// Utility API: encrypt / decrypt a single value under your own session (development tool; off in production by default)
router.post('/encrypt', encryptionLimiter, auth, validate({ body: encryptBody }), encryptValue);
router.post('/decrypt', encryptionLimiter, auth, validate({ body: decryptBody }), decryptValue);

export default router;
