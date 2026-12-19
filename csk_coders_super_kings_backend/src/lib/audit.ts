import type { Request } from 'express';
import { AuditLog } from '../models';

const SECRET_KEY = /pass(word)?|secret|token|authorization|api[-_]?key|ciphertext|authtag/i;

/** Drop anything that looks like a secret before it reaches audit meta. */
export function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !SECRET_KEY.test(k))
        .map(([k, v]) => [k, scrub(v)]),
    );
  }
  return value;
}

export interface AuditActor {
  merchantId: string | null; // null for platform-level actions
  actorId: string | null;
  requestId: string | null;
}

/** Writes one audit log document. */
export async function writeAudit(
  who: AuditActor,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  meta?: Record<string, unknown>,
) {
  await AuditLog.create({
    merchantId: who.merchantId,
    actorId: who.actorId,
    requestId: who.requestId,
    action,
    entityType,
    entityId,
    summary,
    meta: meta ? (scrub(meta) as Record<string, unknown>) : null,
  });
}

/** Record a create/update/delete or decision. */
export async function audit(
  req: Request,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  meta?: Record<string, unknown>,
) {
  await writeAudit(
    { merchantId: req.merchantId ?? null, actorId: req.user?.id ?? null, requestId: req.requestId ?? null },
    action,
    entityType,
    entityId,
    summary,
    meta,
  );
}
