import { Router } from 'express';
import * as c from '../controllers/manual.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { manualBody } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { catalogueQuery, checkBody, lookupQuery, manualParams, saveBody } from '../validators/manual';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');

const manual = Router();
manual.use(auth, tenant);
manual.post('/:kind/check', c.kindRole, validate({ params: manualParams, body: checkBody }), c.check);
manual.post('/:kind', c.kindRole, manualBody, validate({ params: manualParams, body: saveBody }), c.save);

export const catalogueRoutes = Router();
catalogueRoutes.use(auth, tenant);
catalogueRoutes.get('/apps', everyone, validate({ query: catalogueQuery }), c.catalogue);

// Mounted at /people ahead of the People screen's router (routes/people.ts), so sign-in runs on this one
// path only and every other /people request falls through to that router untouched.
export const peopleLookupRoutes = Router();
peopleLookupRoutes.get('/lookup', auth, tenant, everyone, validate({ query: lookupQuery }), c.lookupPerson);

export default manual;
