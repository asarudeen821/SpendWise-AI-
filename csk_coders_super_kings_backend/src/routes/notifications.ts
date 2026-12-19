import { Router } from 'express';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import * as service from '../services/notifications.service';
import { idsBody, listNotificationsQuery, notificationIdParams } from '../validators/notifications';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);
const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');

router.get('/', everyone, validate({ query: listNotificationsQuery }), async (req, res) => {
  const { category, unread, limit, cursor } = req.valid.query;
  res.json(await service.list(req.db, req.user.id, { categories: category, unread, limit, cursor }));
});
router.post('/read-all', everyone, async (req, res) => {
  res.json(await service.markAllRead(req.db, req.user.id));
});
router.post('/unread', everyone, validate({ body: idsBody }), async (req, res) => {
  await service.markUnread(req.db, req.user.id, req.valid.body.ids);
  res.status(204).end();
});
router.post('/:id/read', everyone, validate({ params: notificationIdParams }), async (req, res) => {
  res.json(await service.markRead(req.db, req.user.id, req.valid.params.id));
});

export default router;
