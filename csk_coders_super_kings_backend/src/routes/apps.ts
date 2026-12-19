import { Router } from 'express';
import * as c from '../controllers/apps.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { appIdParams, createAppBody, listAppsQuery, updateAppBody } from '../validators/apps';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const manage = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');
// APP_OWNER may edit, but the service limits them to their own apps and a few fields
const edit = requireRole('OWNER', 'ADMIN', 'PROCUREMENT', 'APP_OWNER');
const admins = requireRole('OWNER', 'ADMIN');

router.get('/', everyone, validate({ query: listAppsQuery }), c.list);
router.get('/:id', everyone, validate({ params: appIdParams }), c.get);
router.post('/', manage, validate({ body: createAppBody }), c.create);
router.patch('/:id', edit, validate({ params: appIdParams, body: updateAppBody }), c.update);
router.delete('/:id', admins, validate({ params: appIdParams }), c.remove);

export default router;
