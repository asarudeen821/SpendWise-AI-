import { Router } from 'express';
import * as c from '../controllers/subscriptions.controller';
import * as d from '../controllers/subscriptionDetail.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { subscriptionBody } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { reassignSeatBody, seatParams, seatsQuery, subscriptionIdParams, updateSubscriptionBody, usageQuery } from '../validators/subscriptionDetail';
import * as m from '../controllers/manual.controller';
import { pricesBody } from '../validators/manual';
import { bulkSubscriptionsBody, createSubscriptionBody, listSubscriptionsQuery, subscriptionFilterQuery } from '../validators/subscriptions';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const create = requireRole('OWNER', 'ADMIN', 'PROCUREMENT');
const bulk = requireRole('OWNER', 'ADMIN', 'PROCUREMENT', 'APP_OWNER'); // an app owner only on apps they own

router.get('/', everyone, validate({ query: listSubscriptionsQuery }), c.list);
router.get('/options', everyone, c.options);
router.get('/export.csv', everyone, validate({ query: subscriptionFilterQuery }), c.exportCsv);
// Role first, so a refused request never buffers a file
router.post('/', create, subscriptionBody, validate({ body: createSubscriptionBody }), c.create);
router.get('/missing-prices', requireRole('OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE'), m.missingPrices);
router.patch('/prices', create, validate({ body: pricesBody }), m.setPrices);
router.patch('/bulk', bulk, validate({ body: bulkSubscriptionsBody }), c.bulk);

// One subscription. These come last so /options, /export.csv and /bulk are matched first.
const params = { params: subscriptionIdParams };
const edit = requireRole('OWNER', 'ADMIN', 'PROCUREMENT', 'APP_OWNER'); // an app owner only on their own app, and only the renewal date
router.get('/:id', everyone, validate(params), d.get);
router.get('/:id/usage', everyone, validate({ ...params, query: usageQuery }), d.usage);
router.get('/:id/seats', everyone, validate({ ...params, query: seatsQuery }), d.seats);
router.patch('/:id', edit, validate({ ...params, body: updateSubscriptionBody }), d.update);
router.patch('/:id/seats/:seatId', edit, validate({ params: seatParams, body: reassignSeatBody }), d.reassignSeat);
router.post('/:id/suggestion/withdraw', requireRole('OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER'), validate(params), d.withdraw);

export default router;
