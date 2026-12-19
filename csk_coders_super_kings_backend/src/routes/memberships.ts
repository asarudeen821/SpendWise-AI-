import { Router } from 'express';
import * as c from '../controllers/profile.controller';
import { auth } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { merchantIdParams } from '../validators/profile';

// User-level: a user removes their OWN membership. No X-Merchant-Id; the company is the path param,
// checked against the caller's memberships (404 when they don't belong to it).
const router = Router();
router.use(auth);

router.delete('/:merchantId', authLimiter, validate({ params: merchantIdParams }), c.leaveCompany);

export default router;
