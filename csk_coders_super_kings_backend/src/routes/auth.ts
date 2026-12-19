import { Router } from 'express';
import * as c from '../controllers/auth.controller';
import * as signup from '../controllers/signup.controller';
import * as twoFactor from '../controllers/twoFactor.controller';
import * as passwordReset from '../controllers/passwordReset.controller';
import { auth } from '../middleware/auth';
import { authLimiter, forgotEmailLimiter, loginLimiter, signupLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  enableTwoFactorBody, forgotBody, loginBody, logoutBody, oauthStartQuery, reauthBody, resendCodeBody, resetBody, signupBody, twoFactorBody, verifyEmailBody,
} from '../validators/auth';

const router = Router();

router.post('/login', loginLimiter, validate({ body: loginBody }), c.login);
router.post('/2fa/verify', authLimiter, validate({ body: twoFactorBody }), c.verifyTwoFactor);
router.post('/refresh', authLimiter, c.refresh); // refresh token comes from the httpOnly cookie
router.post('/logout', authLimiter, validate({ body: logoutBody }), c.logout);
router.post('/logout-all', authLimiter, auth, c.logoutAll);
router.get('/me', auth, c.me);

// Forgot password (signed out). /forgot always answers 200 so it never reveals which emails have an account.
router.post('/forgot', signupLimiter, validate({ body: forgotBody }), forgotEmailLimiter, passwordReset.forgot);
router.post('/reset', authLimiter, validate({ body: resetBody }), passwordReset.reset);

// Sign-up
router.post('/signup', signupLimiter, validate({ body: signupBody }), signup.signup);
router.post('/verify-email', authLimiter, validate({ body: verifyEmailBody }), signup.verifyEmail);
router.post('/verify-email/resend', signupLimiter, validate({ body: resendCodeBody }), signup.resendCode);
router.get('/oauth/:provider/start', signupLimiter, validate({ query: oauthStartQuery }), signup.oauthStart);
router.get('/oauth/:provider/signin', signupLimiter, signup.oauthSignin);
router.get('/oauth/:provider/link', authLimiter, signup.oauthLinkStart); // ?ticket= from POST /api/profile/providers/:p/connect
router.get('/oauth/:provider/callback', authLimiter, signup.oauthCallback);

// Two-step verification settings (signed-in user)
router.post('/2fa/setup', authLimiter, auth, twoFactor.setup);
router.post('/2fa/enable', authLimiter, auth, validate({ body: enableTwoFactorBody }), twoFactor.enable);
router.post('/2fa/disable', authLimiter, auth, validate({ body: reauthBody }), twoFactor.disable);
router.post('/2fa/backup-codes', authLimiter, auth, validate({ body: reauthBody }), twoFactor.regenerateBackupCodes);

export default router;
