import { Router } from 'express';
import * as c from '../controllers/dashboard.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';

// requestId -> auth -> tenant -> requireRole -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');

router.get('/summary', everyone, c.summary);
router.get('/next-steps', everyone, c.nextSteps);

export default router;
