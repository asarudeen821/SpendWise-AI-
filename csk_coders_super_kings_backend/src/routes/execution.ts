import { Router } from 'express';
import * as c from '../controllers/execution.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { proofFile } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { evidenceBody, fileTokenParams, listTasksQuery, makeManualBody, noBody, taskIdParams, verifyBody } from '../validators/execution';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const arrange = requireRole('OWNER', 'ADMIN', 'PROCUREMENT'); // try again, give it to a person
const check = requireRole('OWNER', 'ADMIN', 'FINANCE'); // count a saving as realised

router.get('/assignees', arrange, c.assignees); // for "Give it to a person"
router.get('/tasks', everyone,validate({ query: listTasksQuery }), c.list);
router.get('/tasks/:id', everyone, validate({ params: taskIdParams }), c.get);
// start / done / evidence: the person it is given to, or an owner or admin (checked against the task)
router.post('/tasks/:id/start', everyone, validate({ params: taskIdParams, body: noBody }), c.start);
router.post('/tasks/:id/done', everyone, validate({ params: taskIdParams, body: noBody }), c.done);
router.post('/tasks/:id/retry', arrange, validate({ params: taskIdParams, body: noBody }), c.retry);
router.post('/tasks/:id/make-manual', arrange, validate({ params: taskIdParams, body: makeManualBody }), c.makeManual);
router.post('/tasks/:id/evidence', everyone, validate({ params: taskIdParams }), proofFile, validate({ params: taskIdParams, body: evidenceBody }), c.evidence);
router.post('/tasks/:id/verify', check, validate({ params: taskIdParams, body: verifyBody }), c.verify);

export default router;

/** Public: signed 10-minute links to a proof file. Mounted apart from the rest, so it needs no Bearer token. */
export const executionFileRoutes = Router();
executionFileRoutes.get('/:token', validate({ params: fileTokenParams }), c.download);
