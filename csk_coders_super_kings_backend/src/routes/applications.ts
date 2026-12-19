import { Router } from 'express';
import * as c from '../controllers/applications.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import {
  applicationIdParams, approveBody, askOwnerBody, createApplicationBody, discoveriesBody, flagBody, listApplicationsQuery,
} from '../validators/applications';

// Applications (incl. shadow IT). requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
// Approving buys the app, so the same people who add subscriptions decide
const manage = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');
const admins = requireRole('OWNER', 'ADMIN');

router.get('/', everyone, validate({ query: listApplicationsQuery }), c.list);
router.get('/options', everyone, c.options);
router.post('/', manage, validate({ body: createApplicationBody }), c.create);
router.post('/discoveries', admins, validate({ body: discoveriesBody }), c.discoveries);
router.post('/:id/approve', manage, validate({ params: applicationIdParams, body: approveBody }), c.approve);
router.post('/:id/flag', manage, validate({ params: applicationIdParams, body: flagBody }), c.flag);
router.post('/:id/ask-owner', manage, validate({ params: applicationIdParams, body: askOwnerBody }), c.askOwner);
router.post('/:id/undo', manage, validate({ params: applicationIdParams }), c.undo);

export default router;
