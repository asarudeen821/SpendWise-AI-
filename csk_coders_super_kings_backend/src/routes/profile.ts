import { Router, type RequestHandler } from 'express';
import * as c from '../controllers/profile.controller';
import * as twoFactor from '../controllers/twoFactor.controller';
import { validation } from '../lib/errors';
import { auth } from '../middleware/auth';
import { authLimiter, sensitiveLimiter } from '../middleware/rateLimit';
import { profilePhoto } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { enableTwoFactorBody, passwordOnlyBody } from '../validators/auth';
import {
  changePasswordBody, initialsAvatarBody, listSessionsQuery, providerParams, sessionIdParams, updateProfileBody,
} from '../validators/profile';

// User-level: signed in, no X-Merchant-Id / tenant. Everything acts on req.user only.
const router = Router();
router.use(auth);

router.get('/', c.get);
router.patch('/', validate({ body: updateProfileBody }), c.update);

/** A photo upload (multipart) or initials (JSON), chosen by the request's content type. */
const avatarInput: RequestHandler = (req, res, next) =>
  req.is('multipart/form-data')
    ? profilePhoto(req, res, (err?: unknown) => {
        if (err) return next(err);
        if (!req.file) return next(validation({ photo: 'Attach a photo, or send initials and a colour as JSON' }));
        next();
      })
    : validate({ body: initialsAvatarBody })(req, res, next);
router.post('/avatar', authLimiter, avatarInput, c.setAvatar);

router.post('/password', authLimiter, sensitiveLimiter, validate({ body: changePasswordBody }), c.changePassword);

// Two-step verification: the same service as /api/auth/2fa/*, but turning it off or getting new
// backup codes needs the password only (no authenticator code), as the profile screen asks.
router.post('/2fa/setup', authLimiter, twoFactor.setup);
router.post('/2fa/enable', authLimiter, validate({ body: enableTwoFactorBody }), twoFactor.enable);
router.post('/2fa/disable', authLimiter, sensitiveLimiter, validate({ body: passwordOnlyBody }), twoFactor.disable);
router.post('/2fa/backup-codes', authLimiter, sensitiveLimiter, validate({ body: passwordOnlyBody }), twoFactor.regenerateBackupCodes);

// Linked sign-in accounts
router.post('/providers/:provider/connect', authLimiter, validate({ params: providerParams }), c.connectProvider);
router.delete('/providers/:provider', authLimiter, validate({ params: providerParams }), c.disconnectProvider);

// Where you're signed in
router.get('/sessions', validate({ query: listSessionsQuery }), c.listSessions);
router.delete('/sessions', authLimiter, c.revokeOtherSessions);
router.delete('/sessions/:id', authLimiter, validate({ params: sessionIdParams }), c.revokeSession);

export default router;
