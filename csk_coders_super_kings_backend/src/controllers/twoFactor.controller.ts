import type { Request, Response } from 'express';
import { auditUser } from '../lib/userAudit';
import * as service from '../services/twoFactor.service';
import type { ReauthInput } from '../validators/auth';

// Shared by /api/auth/2fa/* (password + code) and /api/profile/2fa/* (password only).

export const setup = async (req: Request, res: Response) => {
  const r = await service.startSetup(req.user.id);
  // A pending secret was stored (2FA is still off until a code confirms it). Never the secret itself.
  await auditUser(req, {
    action: 'auth.2fa_setup_started',
    summary: `${req.user.email} started setting up two-step verification`,
  });
  res.json(r);
};

export const enable = async (req: Request, res: Response) => {
  const r = await service.enable(req.user.id, req.valid.body.code);
  await auditUser(req, { action: 'auth.2fa_enabled', summary: `${r.user.email} turned on two-step verification`, merchantId: r.auditMerchantId });
  res.json({ twoFactorOn: true, backupCodes: r.backupCodes });
};

export const disable = async (req: Request, res: Response) => {
  const r = await service.disable(req.user.id, req.valid.body as ReauthInput);
  await auditUser(req, { action: 'auth.2fa_disabled', summary: `${r.user.email} turned off two-step verification`, merchantId: r.auditMerchantId });
  res.json({ twoFactorOn: false });
};

export const regenerateBackupCodes = async (req: Request, res: Response) => {
  const r = await service.newBackupCodes(req.user.id, req.valid.body as ReauthInput);
  await auditUser(req, { action: 'auth.backup_codes_regenerated', summary: `${r.user.email} generated new backup codes`, merchantId: r.auditMerchantId });
  res.json({ backupCodes: r.backupCodes });
};
