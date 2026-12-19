import { Router, type RequestHandler } from 'express';
import * as c from '../controllers/onboarding.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import {
  createInvitesBody, saveProgressBody, skipOnboardingBody, updateMerchantBody,
} from '../validators/onboarding';
import { imageUpload } from '../middleware/upload';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const scoped = () => Router().use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const admins = requireRole('OWNER', 'ADMIN');

/** /api/merchant: the company profile (wizard step 1) and where setup is up to. */
export const merchantRoutes = scoped();
merchantRoutes.get('/', everyone, c.getMerchant);
merchantRoutes.patch('/', admins, validate({ body: updateMerchantBody }), c.updateMerchant);
// The web form sends the image as multipart "file"; a JSON { dataUrl } still works
const logoFile = imageUpload('file', { label: 'Logo', maxBytes: 1024 * 1024, types: ['image/png', 'image/jpeg', 'image/webp'], fields: 0 });
const maybeMultipart: RequestHandler = (req, res, next) => (req.is('multipart/form-data') ? logoFile(req, res, next) : next());
merchantRoutes.post('/logo', admins, maybeMultipart, c.setLogo);
merchantRoutes.delete('/logo', admins, c.removeLogo);
merchantRoutes.post('/onboarding/complete', admins, c.completeOnboarding);

/** /api/onboarding: where company setup is up to, so a refresh resumes on the right step. */
export const onboardingRoutes = scoped();
onboardingRoutes.get('/', everyone, c.getProgress);
onboardingRoutes.patch('/', admins, validate({ body: saveProgressBody }), c.saveProgress);
onboardingRoutes.post('/complete', admins, c.finishProgress);
onboardingRoutes.post('/skip', admins, validate({ body: skipOnboardingBody }), c.skipOnboarding);
onboardingRoutes.get('/results', everyone, c.wizardResults);

/** /api/imports and /api/integrations live in routes/integrations.ts. */

/** /api/seed */
export const seedRoutes = scoped();
seedRoutes.post('/sample', admins, c.seedSample);

/** /api/invites */
export const inviteRoutes = scoped();
inviteRoutes.get('/', admins, c.listInvites);
inviteRoutes.post('/', admins, validate({ body: createInvitesBody }), c.createInvites);

