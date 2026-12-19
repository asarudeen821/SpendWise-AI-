import type {
  ApprovalRequest,
  OptimizationRecommendation,
  RenewalItem,
  Subscription,
  UserRole,
} from "@/types/spendwise";

/** Shapes shared by the API routes and the browser. */

export type Tone = "success" | "info" | "warning" | "error";

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  sampleData: boolean;
  /** A throwaway "Try the demo" workspace, removed after 24 hours. */
  isDemo: boolean;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export interface SignedOutResponse {
  authenticated: false;
}

export interface MeResponse {
  authenticated: true;
  user: SessionUser;
  role: UserRole;
  isOwner: boolean;
  tenant: TenantSummary;
  tenants: TenantSummary[];
}

export interface ActivityItem {
  id: number;
  actorId: string | null;
  actorName: string;
  message: string;
  tone: Tone;
  createdAt: string;
}

export interface WorkspaceSnapshot {
  tenant: TenantSummary & { lastSyncedAt: string | null };
  subscriptions: Subscription[];
  recommendations: OptimizationRecommendation[];
  approvals: ApprovalRequest[];
  renewals: RenewalItem[];
  activity: ActivityItem[];
}

export interface MutationResponse {
  workspace: WorkspaceSnapshot;
  message: string;
  tone: Tone;
}

export interface MemberSummary {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  isOwner: boolean;
  verified: boolean;
  joinedAt: string;
  online: boolean;
}

export type OtpPurpose = "login" | "register" | "reset";

export interface OtpTicket {
  ok: true;
  email: string;
  purpose: OtpPurpose;
  /** "email" = sent through SMTP, "console" = printed in the dev server terminal. */
  delivery: "email" | "console";
  resendInSec: number;
  expiresInSec: number;
}

export interface LoginResponse {
  ok: true;
  /** When the email still needs verifying, a code was sent instead of signing in. */
  verify?: OtpTicket;
}

export interface PresenceUser {
  userId: string;
  name: string;
}

/** Messages pushed over the /api/events stream. */
export type LiveEvent =
  | {
      type: "workspace";
      actorId: string | null;
      actorName: string;
      message: string;
      tone: Tone;
      at: string;
    }
  | { type: "presence"; online: PresenceUser[] }
  | { type: "membership"; userId: string; actorId: string };
