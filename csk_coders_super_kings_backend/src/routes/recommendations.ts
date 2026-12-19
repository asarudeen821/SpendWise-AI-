import { Router } from 'express';
import * as c from '../controllers/recommendations.controller';
import { createRecommendation } from '../controllers/licences.controller';
import * as people from '../controllers/people.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { createRecommendationBody } from '../validators/licences';
import { fromPersonBody, personIdParams, undoFromPersonBody } from '../validators/people';
import { dismissBody, listRecommendationsQuery, recommendationIdParams } from '../validators/recommendations';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const act = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT'); // an app owner only on their own ideas
const admins = requireRole('OWNER', 'ADMIN');
// Licences screen: "Reduce by N seats" adds a reduce-quantity idea (the same roles that manage seats)
const manage = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');
const params = { params: recommendationIdParams };

router.get('/', everyone, validate({ query: listRecommendationsQuery }), c.list);
router.post('/', manage, validate({ body: createRecommendationBody }), createRecommendation);
router.post('/refresh', admins, c.refresh); // before /:id
// People screen: a person's seats become ideas sent for approval (an app owner only for their own apps)
router.post('/from-person/:id', act, validate({ params: personIdParams, body: fromPersonBody }), people.fromPerson);
router.post('/from-person/:id/undo', act, validate({ params: personIdParams, body: undoFromPersonBody }), people.undoFromPersonHandler);
router.post('/:id/dismiss', act, validate({ ...params, body: dismissBody }), c.dismiss);
router.post('/:id/restore', act, validate(params), c.restore);

export default router;
