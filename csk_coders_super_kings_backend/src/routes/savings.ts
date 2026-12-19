import { Router } from 'express';
import * as c from '../controllers/savings.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { approveBody, listSavingsQuery, rejectBody, savingIdParams } from '../validators/savings';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const decide = requireRole('OWNER', 'ADMIN', 'FINANCE'); // whether the saving is worth taking
const execute = requireRole('OWNER', 'ADMIN', 'PROCUREMENT'); // doing it (cancel seats, renegotiate)

router.get('/', everyone, validate({ query: listSavingsQuery }), c.list);
router.get('/summary', everyone, c.summary); // before /:id
router.get('/stages', everyone, c.stages);
router.get('/:id', everyone, validate({ params: savingIdParams }), c.get);
router.post('/:id/approve', decide, validate({ params: savingIdParams, body: approveBody }), c.approve);
router.post('/:id/reject', decide, validate({ params: savingIdParams, body: rejectBody }), c.reject);
router.post('/:id/implement', execute, validate({ params: savingIdParams, body: approveBody }), c.implement);

export default router;
