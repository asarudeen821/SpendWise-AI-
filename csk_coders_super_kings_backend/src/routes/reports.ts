import { Router } from 'express';
import * as c from '../controllers/reports.controller';
import { auth } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import {
  alertPatchBody, anomalyPatchBody, idParams, listAnomaliesQuery, listReportsQuery, newReportBody, noBody, pilotQuery, preferenceBody,
} from '../validators/reports';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const check = requireRole('OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'); // mark a finding as checked
const manageAlerts = requireRole('OWNER', 'ADMIN'); // turn alerts on / off for the whole company
const manageReports = requireRole('OWNER', 'ADMIN', 'FINANCE'); // set up reports and send one now

/** /api/reports */
const router = Router();
router.use(auth, tenant);
router.get('/pilot', everyone, validate({ query: pilotQuery }), c.pilot);
router.get('/pilot.pdf', everyone, validate({ query: pilotQuery }), c.pilotDownload);
router.get('/anomalies', everyone, validate({ query: listAnomaliesQuery }), c.listAnomalies);
router.patch('/anomalies/:id', check, validate({ params: idParams, body: anomalyPatchBody }), c.patchAnomaly);
router.get('/scheduled', everyone, validate({ query: listReportsQuery }), c.listReports);
router.post('/scheduled', manageReports, validate({ body: newReportBody }), c.createReport);
router.post('/:id/run', manageReports, validate({ params: idParams, body: noBody }), c.runReport);
export default router;

/** /api/alerts */
export const alertRoutes = Router();
alertRoutes.use(auth, tenant);
alertRoutes.get('/', everyone, c.listAlerts);
alertRoutes.patch('/', manageAlerts, validate({ body: alertPatchBody }), c.patchAlert);
// Each person's own choice: alerts as they happen, or one digest at 9 am
alertRoutes.get('/preference', everyone, c.getPreference);
alertRoutes.put('/preference', everyone, validate({ body: preferenceBody }), c.putPreference);
