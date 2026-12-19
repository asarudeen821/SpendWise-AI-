import { Router } from 'express';
import * as c from '../controllers/search.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { searchQuery } from '../validators/search';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');

/** /api/search?q= (2 to 80 characters): the Ctrl K palette. */
router.get('/', everyone, validate({ query: searchQuery }), c.search);

export default router;
