import { Router } from 'express';
import * as c from '../controllers/support.controller';
import { auth } from '../middleware/auth';
import { optionalCompany } from '../middleware/optionalCompany';
import { supportTicketLimiter } from '../middleware/rateLimit';
import { screenshot } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { createTicketBody } from '../validators/support';

// Signed-in users; a company is optional (X-Merchant-Id, verified, never from the body).
// The limiter runs before the upload, so a blocked user's 5 MB file is never read.
const router = Router();
router.use(auth);

router.post('/tickets', supportTicketLimiter, optionalCompany, screenshot, validate({ body: createTicketBody }), c.createTicket);

export default router;
