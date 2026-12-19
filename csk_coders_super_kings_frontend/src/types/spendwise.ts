export type UserRole =
  | "Procurement Lead"
  | "IT / App Owner"
  | "Finance Controller"
  | "Executive";

export type SubscriptionCategory =
  | "CRM"
  | "Design"
  | "Collaboration"
  | "Engineering"
  | "Productivity"
  | "Marketing";

export type LicenseUserStatus = "Active" | "Rarely Used" | "Unused (30d+)" | "Departed";

export interface LicenseUser {
  id: string;
  name: string;
  email: string;
  department: string;
  role: string;
  lastActiveDaysAgo: number;
  status: LicenseUserStatus;
  monthlyCost: number;
}

export interface Subscription {
  id: string;
  name: string;
  vendor: string;
  category: SubscriptionCategory;
  department: string;
  owner: string;
  ownerEmail: string;
  planTier: string;
  billingCycle: "Annual" | "Monthly";
  annualSpend: number;
  costPerSeatMonthly: number;
  purchasedSeats: number;
  activeSeats: number;
  rarelyUsedSeats: number;
  unusedSeats: number;
  departedSeats: number;
  renewalDate: string; // ISO YYYY-MM-DD
  noticeDeadline: string; // ISO YYYY-MM-DD
  autoRenew: boolean;
  duplicateWith?: string;
  isShadowIt?: boolean;
  sourceSystems: ("Procurement" | "Finance" | "SSO/Usage" | "Corp Card")[];
  users: LicenseUser[];
}

export interface AddSubscriptionInput {
  name: string;
  vendor: string;
  category: SubscriptionCategory;
  department: string;
  owner: string;
  planTier: string;
  purchasedSeats: number;
  activeSeats: number;
  costPerSeatMonthly: number;
  renewalDate: string;
  autoRenew: boolean;
  isShadowIt?: boolean;
}

export type OptimizationActionType =
  | "Reassign"
  | "Downgrade"
  | "Consolidate"
  | "Cancel";

export type OptimizationStatus = "Open" | "Routed" | "Approved" | "Dismissed";

export interface OptimizationRecommendation {
  id: string;
  subscriptionId: string;
  appName: string;
  actionType: OptimizationActionType;
  title: string;
  description: string;
  rationale: string;
  affectedSeats: number;
  estimatedAnnualSavings: number;
  confidenceScore: number;
  department: string;
  targetOwner: string;
  status: OptimizationStatus;
}

export type ApprovalStage =
  | "Pending App Owner"
  | "Pending Finance"
  | "Pending Procurement"
  | "Approved"
  | "Rejected";

export interface ApprovalRequest {
  id: string;
  recommendationId?: string;
  appName: string;
  actionType: OptimizationActionType | "Renewal Decision";
  summary: string;
  department: string;
  requestedBy: string;
  requestedAt: string;
  annualSavings: number;
  stage: ApprovalStage;
  approverRole: UserRole;
  notes?: string;
}

export type RenewalDecision = "Pending Review" | "Renegotiate" | "Renew As-Is" | "Cancel";

export interface RenewalItem {
  id: string;
  subscriptionId: string;
  appName: string;
  vendor: string;
  department: string;
  owner: string;
  annualSpend: number;
  potentialSavings: number;
  renewalDate: string;
  noticeDeadline: string;
  daysUntilRenewal: number;
  autoRenew: boolean;
  decision: RenewalDecision;
  negotiationNote?: string;
}

export interface PilotTrendPoint {
  month: string;
  baselineSpend: number;
  optimizedSpend: number;
  realizedSavings: number;
}
