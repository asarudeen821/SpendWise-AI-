import { Router, type RequestHandler } from 'express';
import { env } from '../config/env';
import * as c from '../controllers/settings.controller';
import { auth } from '../middleware/auth';
import { requirePlatformAdmin, requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { imageUpload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { startPurgeSchedule } from '../services/settings.service';
import { createInvitesBody } from '../validators/onboarding';
import { merchantIdParams } from '../validators/platform';
import {
  approvalChainBody, auditExportQuery, auditQuery, changeRoleBody, createDepartmentBody, idParams, listDepartmentsQuery,
  notificationPolicyBody, removeMerchantBody, updateDepartmentBody, updateGeneralBody,
} from '../validators/settings';

/**
 * Company settings API (the Settings screen). One router, mounted once at /api ahead of the other
 * routers. Every route carries its own chain, so tenant() opens its transaction only for these paths:
 *   requestId -> auth -> tenant -> requireRole -> validate -> handler
 * Writes: OWNER and ADMIN. The audit log: OWNER, ADMIN and FINANCE. GET /api/merchant (everyone) and
 * GET /api/invites stay where they were (routes/onboarding.ts). The ones defined here as well as there
 * (PATCH /merchant, the logo, POST /invites) take over: same answers, plus a stricter time zone check
 * and old -> new values in the audit log.
 */
const router = Router();

const company = [auth, tenant];
const admins = requireRole('OWNER', 'ADMIN');
const auditReaders = requireRole('OWNER', 'ADMIN', 'FINANCE');

// ---- General
const logoFile = imageUpload('file', { label: 'Logo', maxBytes: 1024 * 1024, types: ['image/png', 'image/jpeg', 'image/webp'], fields: 0 });
const maybeMultipart: RequestHandler = (req, res, next) => (req.is('multipart/form-data') ? logoFile(req, res, next) : next());
router.patch('/merchant', ...company, admins, validate({ body: updateGeneralBody }), c.updateGeneral);
router.post('/merchant/logo', ...company, admins, maybeMultipart, c.setLogo);
router.delete('/merchant/logo', ...company, admins, c.removeLogo);

// ---- Members and invites
router.get('/members', ...company, admins, c.listMembers);
router.patch('/members/:id', ...company, admins, validate({ params: idParams, body: changeRoleBody }), c.changeRole);
router.delete('/members/:id', ...company, admins, validate({ params: idParams }), c.removeMember);
router.post('/invites', ...company, admins, validate({ body: createInvitesBody }), c.createInvites);
router.post('/invites/:id/resend', ...company, admins, validate({ params: idParams }), c.resendInvite);
router.delete('/invites/:id', ...company, admins, validate({ params: idParams }), c.revokeInvite);

// ---- Departments & cost centres
router.get('/departments', ...company, admins, validate({ query: listDepartmentsQuery }), c.listDepartments);
router.post('/departments', ...company, admins, validate({ body: createDepartmentBody }), c.createDepartment);
router.patch('/departments/:id', ...company, admins, validate({ params: idParams, body: updateDepartmentBody }), c.updateDepartment);
router.delete('/departments/:id', ...company, admins, validate({ params: idParams }), c.deleteDepartment);

// ---- Approval chain, notifications
router.get('/approval-chain', ...company, admins, c.getApprovalChain);
router.put('/approval-chain', ...company, admins, validate({ body: approvalChainBody }), c.saveApprovalChain);
router.get('/merchant/notification-policy', ...company, admins, c.getNotificationPolicy);
router.put('/merchant/notification-policy', ...company, admins, validate({ body: notificationPolicyBody }), c.saveNotificationPolicy);

// ---- Audit log (read only)
router.get('/audit', ...company, auditReaders, validate({ query: auditQuery }), c.listAudit);
router.get('/audit/export.csv', ...company, auditReaders, validate({ query: auditExportQuery }), c.exportAudit);

// ---- Danger zone
router.delete('/merchant', ...company, admins, validate({ body: removeMerchantBody }), c.removeMerchant);
// Support undoes a removal within 30 days (platform admins, no company context)
router.post('/platform/merchants/:id/restore', auth, requirePlatformAdmin, validate({ params: merchantIdParams }), c.restoreMerchant);

// Removed companies are deleted for good 30 days after removal (not while tests run)
if (env.NODE_ENV !== 'test') startPurgeSchedule();

export default router;
