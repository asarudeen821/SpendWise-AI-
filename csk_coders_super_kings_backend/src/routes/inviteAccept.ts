import { Router, type RequestHandler } from 'express';
import * as c from '../controllers/inviteAccept.controller';
import { auth } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { acceptInviteBody, inviteTokenParams } from '../validators/onboarding';

/** Signed-in if a Bearer token is sent (and then it must be valid); anonymous otherwise. */
const optionalAuth: RequestHandler = (req, res, next) => (req.header('authorization') ? auth(req, res, next) : next());

/**
 * /api/invites/:token (public: the emailed link is the credential). Mounted BEFORE the company-scoped
 * /api/invites routes; anything that does not match here falls through to them untouched.
 */
const router = Router();
router.get('/:token', authLimiter, validate({ params: inviteTokenParams }), c.preview);
router.post('/:token/accept', authLimiter, optionalAuth, validate({ params: inviteTokenParams, body: acceptInviteBody }), c.accept);

export default router;
