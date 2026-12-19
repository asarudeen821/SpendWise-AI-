import { Router } from 'express';
import * as c from '../controllers/renewals.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { renewalDecisionBody, renewalIdParams, renewalsIcsQuery, renewalsListQuery } from '../validators/renewals';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
// APP_OWNER may decide only for apps they own: checked in the service
const deciders = requireRole('OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT', 'APP_OWNER');

router.get('/', everyone, validate({ query: renewalsListQuery }), c.list);
router.get('/ics', everyone, validate({ query: renewalsIcsQuery }), c.icsAll); // before /:id
router.get('/:id/ics', everyone, validate({ params: renewalIdParams }), c.ics);
router.post('/:id/decision', deciders, validate({ params: renewalIdParams, body: renewalDecisionBody }), c.decideHandler);
router.post('/:id/decision/undo', deciders, validate({ params: renewalIdParams }), c.undoHandler);

export default router;
