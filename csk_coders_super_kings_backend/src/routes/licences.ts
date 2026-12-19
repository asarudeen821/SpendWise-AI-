import { Router } from 'express';
import * as c from '../controllers/licences.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { poolQuery, reassignBody, subscriptionIdParams } from '../validators/licences';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const manage = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');

router.get('/pool', everyone, validate({ query: poolQuery }), c.pool);
router.post('/:subscriptionId/reassign', manage, validate({ params: subscriptionIdParams, body: reassignBody }), c.reassign);

export default router;
