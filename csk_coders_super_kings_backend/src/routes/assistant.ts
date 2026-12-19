import { Router } from 'express';
import * as c from '../controllers/assistant.controller';
import { auth } from '../middleware/auth';
import { assistantLimiter } from '../middleware/rateLimit';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { askBody, conversationIdParams, feedbackBody, listConversationsQuery } from '../validators/assistant';

// requestId -> auth -> [limiter] -> tenant -> requireRole -> validate -> handler
// Every company role may ask; the tools are read-only and RLS-scoped to the X-Merchant-Id company.
const router = Router();
router.use(auth);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');

router.post('/ask', assistantLimiter, tenant, everyone, validate({ body: askBody }), c.ask);
router.get('/conversations', tenant, everyone, validate({ query: listConversationsQuery }), c.listConversations);
router.get('/conversations/:id', tenant, everyone, validate({ params: conversationIdParams }), c.getConversation);
router.post('/feedback', tenant, everyone, validate({ body: feedbackBody }), c.feedback);

export default router;
