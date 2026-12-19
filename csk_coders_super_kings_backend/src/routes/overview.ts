import { Router } from 'express';
import * as c from '../controllers/overview.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';

const router = Router();
router.use(auth, tenant);

router.get('/', requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER'), c.get);

export default router;
