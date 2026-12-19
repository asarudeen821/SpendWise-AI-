import { Router } from 'express';
import * as c from '../controllers/people.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { peopleListQuery, personIdParams, unmatchedQuery } from '../validators/people';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const admins = requireRole('OWNER', 'ADMIN');

router.get('/', everyone, validate({ query: peopleListQuery }), c.list);
router.get('/unmatched', admins, validate({ query: unmatchedQuery }), c.unmatched); // before /:id
router.get('/:id', everyone, validate({ params: personIdParams }), c.get);

export default router;
