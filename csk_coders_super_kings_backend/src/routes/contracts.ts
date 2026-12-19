import { Router, type RequestHandler } from 'express';
import * as x from '../controllers/contractExtract.controller';
import * as c from '../controllers/contracts.controller';
import { auth } from '../middleware/auth';
import { extractLimiter } from '../middleware/rateLimit';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { contractPdf, contractUpload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import {
  contractFileQuery,
  contractIdParams,
  createContractBody,
  extractJobParams,
  fileDownloadQuery,
  fileTokenParams,
  fromJobBody,
  listContractsQuery,
  listExtractQuery,
  updateContractBody,
} from '../validators/contracts';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const router = Router();
router.use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
/** Add contracts, change their terms and upload documents. */
const manage = requireRole('OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT');
/** Read a contract with AI: the contract editors, and app owners (who may save only to their own apps). */
const readers = requireRole('OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT', 'APP_OWNER');

/**
 * POST /api/contracts takes two bodies: the hand-entry form, or { jobId, subscriptionId, fields } to save what a
 * reading found. Each is checked against its own schema (and roles), so the field errors stay specific.
 */
const isFromJob = (body: unknown) => typeof body === 'object' && body !== null && 'jobId' in body;
const createEither: RequestHandler[] = [
  readers,
  (req, res, next) => (isFromJob(req.body) ? next() : manage(req, res, next)),
  (req, res, next) => validate({ body: isFromJob(req.body) ? fromJobBody : createContractBody })(req, res, next),
  (req, res, next) => (isFromJob(req.body) ? x.saveFromJob(req, res) : c.create(req, res)).catch(next),
];

// The reader's routes come before /:id, so "extract" is never read as a contract id.
// Role first, then the rate limit and the upload, so a refused request never buffers a file.
router.post('/extract', readers, extractLimiter, contractUpload, x.extract);
router.post('/extract/sample', readers, extractLimiter, x.sample);
router.get('/extract', readers, validate({ query: listExtractQuery }), x.list);
router.get('/extract/:jobId', readers, validate({ params: extractJobParams }), x.get);
router.get('/extract/:jobId/file', readers, validate({ params: extractJobParams }), x.file);

router.get('/', everyone, validate({ query: listContractsQuery }), c.list);
router.post('/', ...createEither);
router.get('/:id', everyone, validate({ params: contractIdParams }), c.get);
router.patch('/:id', manage, validate({ params: contractIdParams, body: updateContractBody }), c.update);
router.get('/:id/file', everyone, validate({ params: contractIdParams, query: contractFileQuery }), c.file);
// Role and id are checked before the upload is read, so a refused request never buffers a file.
router.post('/:id/file', manage, validate({ params: contractIdParams }), contractPdf, c.upload);

export default router;

/** PUBLIC on purpose: the signed, 10-minute link a browser opens (it can't send a Bearer token). */
export const contractFileRoutes = Router();
contractFileRoutes.get('/:token', validate({ params: fileTokenParams, query: fileDownloadQuery }), c.download);
