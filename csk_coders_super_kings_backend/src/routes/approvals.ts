import { Router } from 'express';
import * as c from '../controllers/approvals.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import {
  approvalIdParams,
  approveBody,
  createApprovalsBody,
  listApprovalsQuery,
  rejectBody,
  requestChangesBody,
  resubmitBody,
} from '../validators/approvals';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const send = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT'); // an app owner only for their own apps
const decide = requireRole('APP_OWNER', 'FINANCE', 'PROCUREMENT'); // the three steps; whose turn it is is checked inside
const params = { params: approvalIdParams };

router.get('/', everyone, validate({ query: listApprovalsQuery }), c.list);
router.post('/', send, validate({ body: createApprovalsBody }), c.create);
router.get('/:id', everyone, validate(params), c.get);
router.post('/:id/approve', decide, validate({ ...params, body: approveBody }), c.approve);
router.post('/:id/request-changes', decide, validate({ ...params, body: requestChangesBody }), c.requestChanges);
router.post('/:id/reject', decide, validate({ ...params, body: rejectBody }), c.reject);
router.post('/:id/resubmit', send, validate({ ...params, body: resubmitBody }), c.resubmit);

export default router;
