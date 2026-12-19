import { Router } from 'express';
import * as c from '../controllers/usage.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { usageAppsQuery, usageEventsBody, usageQuery } from '../validators/usage';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const admins = requireRole('OWNER', 'ADMIN');

router.get('/summary', everyone, validate({ query: usageQuery }), c.summary);
router.get('/trend', everyone, validate({ query: usageQuery }), c.trend);
router.get('/by-team', everyone, validate({ query: usageQuery }), c.byTeam);
router.get('/apps', everyone, validate({ query: usageAppsQuery }), c.apps);
router.post('/events', admins, validate({ body: usageEventsBody }), c.ingest);

export default router;
