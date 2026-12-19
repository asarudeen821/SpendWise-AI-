import { Router } from 'express';
import * as c from '../controllers/me.controller';
import { auth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { updateMeBody } from '../validators/me';

// User-level routes: signed in, but no X-Merchant-Id / tenant (the chooser runs before a company is picked).
const router = Router();
router.use(auth);

router.get('/', c.getMe);
router.get('/memberships', c.memberships);
router.patch('/', validate({ body: updateMeBody }), c.update);

export default router;
