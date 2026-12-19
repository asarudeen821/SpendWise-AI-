import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IAuditLog {
  _id: string;
  merchantId: string | null;
  actorId: string | null;
  requestId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}

export type AuditLog = HydratedDocument<IAuditLog>;

const schema = createSchema<IAuditLog>(
  {
    merchantId: { type: String, default: null },
    actorId: { type: String, default: null },
    requestId: { type: String, default: null },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, default: null },
    summary: { type: String, required: true },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  { collection: 'audit_logs', timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ merchantId: 1, createdAt: -1 });

export const AuditLog = getOrCreateModel<IAuditLog>('AuditLog', schema);
