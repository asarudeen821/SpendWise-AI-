import { Router } from 'express';
import * as c from '../controllers/platform.controller';
import { auth } from '../middleware/auth';
import { requirePlatformAdmin } from '../middleware/requireRole';
import { validate } from '../middleware/validate';
import { listMerchantsQuery, merchantIdParams, reasonBody, setPausedBody } from '../validators/platform';

// requestId -> auth -> platform-admin check (404 for everyone else; no tenant / membership) -> validate -> handler.
// Cross-company reads run in lib/platformDb.ts withPlatform() (SET LOCAL app.platform = 'on').
const router = Router();
router.use(auth, requirePlatformAdmin);

router.get('/merchants', validate({ query: listMerchantsQuery }), c.listMerchants);
router.post('/merchants/:id/pause', validate({ params: merchantIdParams, body: reasonBody }), c.pause);
router.post('/merchants/:id/resume', validate({ params: merchantIdParams, body: reasonBody }), c.resume);
router.patch('/merchants/:id/paused', validate({ params: merchantIdParams, body: setPausedBody }), c.setPaused);
router.post('/impersonate/:id', validate({ params: merchantIdParams }), c.impersonate);

export default router;
