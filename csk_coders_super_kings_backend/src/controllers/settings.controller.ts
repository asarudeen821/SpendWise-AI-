import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { validation } from '../lib/errors';
import { Merchant, User } from '../models';
import * as onboarding from '../services/onboarding.service';
import * as service from '../services/settings.service';
import { logoBody } from '../validators/onboarding';

/** Who is acting: role from the verified membership, name for emails and notifications. */
async function actor(req: Request): Promise<service.Actor> {
  const user = await User.findById(req.user.id).select('name email');
  return { id: req.user.id, role: req.role, name: user?.name || user?.email || 'A colleague' };
}

// ---- general (PATCH /api/merchant, the logo)
export const updateGeneral = async (req: Request, res: Response) => {
  const { merchant, changes } = await service.updateGeneral(req.db, req.role, req.valid.body);
  const changed = Object.keys(changes);
  if (changed.length) {
    // old -> new for every field that changed (nothing is recorded when nothing changed)
    await audit(req, 'merchant.update', 'Merchant', req.merchantId, `Updated company details (${changed.join(', ')})`, {
      item: merchant.name,
      changed,
      changes,
    });
  }
  res.json(merchant);
};

/** The logo itself is too big for the log: it records whether there was one before and after. */
const hadLogo = async (req: Request) =>
  Boolean((await Merchant.findById(req.merchantId).select('logoUrl'))?.logoUrl);

/** A multipart "file" (the web form) or a JSON { dataUrl }, as before. */
export const setLogo = async (req: Request, res: Response) => {
  let dataUrl: string;
  if (req.file) {
    dataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  } else {
    const parsed = logoBody.safeParse(req.body);
    if (!parsed.success) throw validation({ file: 'Choose a PNG, JPG or WebP image under 1 MB' });
    dataUrl = parsed.data.dataUrl;
  }
  const before = await hadLogo(req);
  const out = await onboarding.setLogo(req.db, req.role, dataUrl);
  await audit(req, 'merchant.logo', 'Merchant', req.merchantId, 'Changed the company logo', {
    item: 'Logo',
    changes: { logo: { from: before ? 'previous logo' : null, to: 'new logo' } },
  });
  res.json(out);
};

export const removeLogo = async (req: Request, res: Response) => {
  const before = await hadLogo(req);
  await onboarding.removeLogo(req.db, req.role);
  await audit(req, 'merchant.logo', 'Merchant', req.merchantId, 'Removed the company logo', {
    item: 'Logo',
    changes: { logo: { from: before ? 'previous logo' : null, to: null } },
  });
  res.status(204).end();
};

// ---- members
export const listMembers = async (req: Request, res: Response) => {
  res.json(await service.listMembers(req.db, req.user.id));
};

export const changeRole = async (req: Request, res: Response) => {
  const out = await service.changeRole(req.db, await actor(req), req.valid.params.id, req.valid.body);
  if (out.changed) {
    await audit(req, 'member.role_change', 'Membership', out.member.id,
      `Changed ${out.member.email}'s role from ${out.from} to ${out.to}`,
      { item: out.member.email, userId: out.member.userId, changes: { role: { from: out.from, to: out.to } } });
  }
  res.json(out.member);
};

export const removeMember = async (req: Request, res: Response) => {
  const out = await service.removeMember(req.db, await actor(req), req.valid.params.id);
  await audit(req, 'member.remove', 'Membership', req.valid.params.id, `Removed ${out.email} (${out.role}) from the company`,
    { item: out.email, userId: out.userId, changes: { role: { from: out.role, to: null } } });
  res.status(204).end();
};

// ---- invites
/** POST /api/invites: same answer as before ({ results, sent, rejected }); the log gets old -> new. */
export const createInvites = async (req: Request, res: Response) => {
  const who = await actor(req);
  const results = await onboarding.createInvites(req.db, { id: who.id, name: who.name }, req.valid.body);
  for (const r of results.filter((x) => x.inviteId)) {
    await audit(req, 'invite.create', 'Invite', r.inviteId, `Invited ${r.email} as ${r.role}`, {
      item: r.email,
      email: r.email,
      role: r.role,
      outcome: r.status,
      changes: {
        status: { from: r.status === 'RESENT' ? 'PENDING' : null, to: 'PENDING' },
        role: { from: null, to: r.role },
      },
    });
  }
  res.status(201).json({ results, ...onboarding.summariseInvites(results) });
};

export const resendInvite = async (req: Request, res: Response) => {
  const { invite, fromExpiry } = await service.resendInvite(req.db, await actor(req), req.valid.params.id);
  await audit(req, 'invite.resend', 'Invite', invite.id, `Resent the invite to ${invite.email}`,
    { item: invite.email, changes: { expiresAt: { from: fromExpiry, to: invite.expiresAt } } });
  res.json(invite);
};

export const revokeInvite = async (req: Request, res: Response) => {
  const out = await service.revokeInvite(req.db, req.valid.params.id);
  await audit(req, 'invite.revoke', 'Invite', out.id, `Cancelled the invite to ${out.email}`,
    { item: out.email, changes: { status: { from: 'PENDING', to: 'REVOKED' } } });
  res.status(204).end();
};

// ---- departments
export const listDepartments = async (req: Request, res: Response) => {
  res.json(await service.listDepartments(req.db, req.valid.query));
};

export const createDepartment = async (req: Request, res: Response) => {
  const d = await service.createDepartment(req.db, req.valid.body);
  await audit(req, 'department.create', 'Department', d.id, `Added department ${d.name}`, {
    item: d.name,
    changes: {
      name: { from: null, to: d.name },
      costCentre: { from: null, to: d.costCentre },
      headUserId: { from: null, to: d.headUserId },
    },
  });
  res.status(201).json(d);
};

export const updateDepartment = async (req: Request, res: Response) => {
  const { department, changes } = await service.updateDepartment(req.db, req.valid.params.id, req.valid.body);
  if (Object.keys(changes).length) {
    await audit(req, 'department.update', 'Department', department.id,
      `Updated department ${department.name} (${Object.keys(changes).join(', ')})`, { item: department.name, changes });
  }
  res.json(department);
};

export const deleteDepartment = async (req: Request, res: Response) => {
  const before = await service.deleteDepartment(req.db, req.valid.params.id);
  await audit(req, 'department.delete', 'Department', req.valid.params.id, `Deleted department ${before.name}`, {
    item: before.name,
    changes: Object.fromEntries(Object.entries(before).map(([k, v]) => [k, { from: v, to: null }])),
  });
  res.status(204).end();
};

// ---- approval chain
export const getApprovalChain = async (req: Request, res: Response) => {
  res.json(await service.getApprovalChain(req.db));
};

export const saveApprovalChain = async (req: Request, res: Response) => {
  const out = await service.saveApprovalChain(req.db, req.valid.body);
  if (out.changed) {
    const on = out.steps.filter((s) => s.on).map((s) => s.role).join(' → ');
    await audit(req, 'approval_chain.update', 'Merchant', req.merchantId, `Changed the approval chain to ${on}`, {
      item: 'Approval chain',
      changes: { steps: { from: out.from, to: out.steps } },
    });
  }
  res.json({ steps: out.steps });
};

// ---- notification policy
export const getNotificationPolicy = async (req: Request, res: Response) => {
  res.json(await service.getNotificationPolicy(req.db));
};

export const saveNotificationPolicy = async (req: Request, res: Response) => {
  const out = await service.saveNotificationPolicy(req.db, req.valid.body.mode);
  if (out.changed) {
    await audit(req, 'notification_policy.update', 'Merchant', req.merchantId,
      `Changed notifications from ${out.from} to ${out.mode}`,
      { item: 'Notifications', changes: { mode: { from: out.from, to: out.mode } } });
  }
  res.json({ mode: out.mode });
};

// ---- audit log
export const listAudit = async (req: Request, res: Response) => {
  res.json(await service.listAudit(req.db, req.valid.query));
};

export const exportAudit = async (req: Request, res: Response) => {
  const csv = await service.exportAudit(req.db, req.valid.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(`﻿${csv}`); // BOM so Excel reads ₹ and names correctly
};

// ---- danger zone
export const removeMerchant = async (req: Request, res: Response) => {
  const out = await service.removeMerchant(req.db, req.valid.body.confirmName);
  await audit(req, 'merchant.remove', 'Merchant', req.merchantId, `Removed company ${out.merchant.name}`, {
    item: out.merchant.name,
    members: out.memberCount,
    restoreUntil: out.restoreUntil.toISOString(),
    changes: { deletedAt: { from: null, to: out.deletedAt.toISOString() } },
  });
  res.json({ removedAt: out.deletedAt.toISOString(), restoreUntil: out.restoreUntil.toISOString() });
};

/** Platform admin (no company context): the audit row is platform-level. */
export const restoreMerchant = async (req: Request, res: Response) => {
  const out = await service.restoreMerchant(req.valid.params.id);
  await audit(req, 'merchant.restore', 'Merchant', out.id, `Restored company ${out.slug}`, {
    item: out.name,
    members: out.members,
    changes: { deletedAt: { from: out.removedAt.toISOString(), to: null } },
  });
  res.json({ id: out.id, name: out.name, slug: out.slug, deletedAt: null, members: out.members });
};
