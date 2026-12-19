import { Router } from 'express';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { User } from '../models';
import { navCounts } from '../services/nav.service';

const router = Router();
router.use(auth, tenant);

router.get('/counts', requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER'), async (req, res) => {
  const user = await User.findById(req.user.id).select('name');
  res.json(await navCounts(req.db, { id: req.user.id, name: user?.name ?? '' }, req.role as string));
});

export default router;
