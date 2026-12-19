import { Router } from 'express';
import * as c from '../controllers/vendors.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { createVendorBody, listVendorsQuery, mergeVendorBody, updateVendorBody, vendorIdParams } from '../validators/vendors';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const manage = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');
const admins = requireRole('OWNER', 'ADMIN');

router.get('/', everyone, validate({ query: listVendorsQuery }), c.list);
router.get('/:id', everyone, validate({ params: vendorIdParams }), c.get);
router.get('/:id/brief', everyone, validate({ params: vendorIdParams }), c.brief);
router.post('/:id/brief/refresh', admins, validate({ params: vendorIdParams }), c.refreshBrief);
router.post('/', manage, validate({ body: createVendorBody }), c.create);
router.patch('/:id', manage, validate({ params: vendorIdParams, body: updateVendorBody }), c.update);
router.post('/:id/merge', admins, validate({ params: vendorIdParams, body: mergeVendorBody }), c.merge);
router.delete('/:id', admins, validate({ params: vendorIdParams }), c.remove);

export default router;
