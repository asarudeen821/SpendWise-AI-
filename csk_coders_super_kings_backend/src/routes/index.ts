import { Router } from 'express';
import { pingDb } from '../models';
import { env } from '../config/env';
import authRoutes from './auth';
import securityRoutes from './security';
import { requestDecryption } from '../middleware/requestDecryption';
import { responseEncryption } from '../middleware/responseEncryption';
import devRoutes from './dev';
import platformRoutes from './platform';
import vendorRoutes from './vendors';
import appRoutes from './apps';
import savingRoutes from './savings';
import approvalRoutes from './approvals';
import overviewRoutes from './overview';
import dashboardRoutes from './dashboard';
import notificationRoutes from './notifications';
import meRoutes from './me';
import helpRoutes from './help';
import supportRoutes from './support';
import profileRoutes from './profile';
import membershipRoutes from './memberships';
import avatarRoutes from './avatars';
import inviteAcceptRoutes from './inviteAccept';
import recommendationRoutes from './recommendations';
import subscriptionRoutes from './subscriptions';
import assistantRoutes from './assistant';
import navRoutes from './nav';
import settingsRoutes from './settings';
import contractRoutes, { contractFileRoutes } from './contracts';
import licenceRoutes from './licences';
import executionRoutes, { executionFileRoutes } from './execution';
import applicationRoutes from './applications';
import usageRoutes from './usage';
import peopleRoutes from './people';
import renewalRoutes from './renewals';
import reportRoutes, { alertRoutes } from './reports';
import searchRoutes from './search';
import {
  inviteRoutes, merchantRoutes, onboardingRoutes, seedRoutes,
} from './onboarding';
import manualRoutes, { catalogueRoutes, peopleLookupRoutes } from './manual';
import { dataCheckRoutes, importRoutes, integrationOAuthRoutes, integrationRoutes } from './integrations';

const router = Router();

router.get('/health', async (_req, res) => {
  try {
    await pingDb();
    res.json({ status: 'ok', db: 'up' });
  } catch {
    res.status(503).json({ error: { code: 'DB_DOWN', message: 'Database unavailable' } });
  }
});

// API encryption: /security first (it is never itself encrypted), then the layer for everything below.
// With ENC_POLICY=DISABLED (the default) the layer passes every request through untouched.
router.use('/security', securityRoutes);
router.use(requestDecryption, responseEncryption);

if (env.NODE_ENV === 'development') router.use('/dev', devRoutes); // dev-only helpers; 404 elsewhere

// Company settings (Settings screen): full paths, ahead of the routers it shares /merchant and /invites with
router.use(settingsRoutes);
router.use('/auth', authRoutes);
router.use('/platform', platformRoutes);
router.use('/vendors', vendorRoutes);
router.use('/apps', appRoutes);
router.use('/savings', savingRoutes);
router.use('/approvals', approvalRoutes);
router.use('/overview', overviewRoutes);
router.use('/me', meRoutes);
router.use('/help', helpRoutes);
router.use('/support', supportRoutes);
router.use('/profile', profileRoutes);
router.use('/memberships', membershipRoutes);
router.use('/avatars', avatarRoutes);
router.use('/merchant', merchantRoutes);
router.use('/onboarding', onboardingRoutes);
router.use('/imports', importRoutes);
router.use('/integrations/oauth', integrationOAuthRoutes); // the provider's redirect: no token, before the signed-in routes
router.use('/integrations', integrationRoutes);
router.use('/data-checks', dataCheckRoutes);
router.use('/manual', manualRoutes);
router.use('/catalogue', catalogueRoutes);
router.use('/people', peopleLookupRoutes); // GET /people/lookup only, before the People router's /:id
router.use('/seed', seedRoutes);
router.use('/invites', inviteAcceptRoutes); // public /:token routes first; the rest fall through
router.use('/invites', inviteRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/notifications', notificationRoutes);
router.use('/recommendations', recommendationRoutes);
router.use('/subscriptions', subscriptionRoutes);
router.use('/assistant', assistantRoutes);
router.use('/nav', navRoutes);
router.use('/contracts', contractRoutes);
router.use('/contract-files', contractFileRoutes); // public: signed 10-minute document links
router.use('/licences', licenceRoutes);
router.use('/execution-files', executionFileRoutes); // public: signed 10-minute proof links (before /execution, which needs sign-in)
router.use('/execution', executionRoutes);
router.use('/applications', applicationRoutes);
router.use('/usage', usageRoutes);
router.use('/people', peopleRoutes);
router.use('/renewals', renewalRoutes);
router.use('/reports', reportRoutes);
router.use('/alerts', alertRoutes);
router.use('/search', searchRoutes);

export default router;
