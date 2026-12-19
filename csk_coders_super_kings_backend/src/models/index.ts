import { connectDb, disconnectDb, pingDb } from '../config/database';
import { AlertDelivery } from './AlertDelivery';
import { AlertDigestItem } from './AlertDigestItem';
import { AlertRule } from './AlertRule';
import { Anomaly } from './Anomaly';
import { App } from './App';
import { Application } from './Application';
import { Approval } from './Approval';
import { ApprovalChainStep } from './ApprovalChainStep';
import { ApprovalEvent } from './ApprovalEvent';
import { AppSeat } from './AppSeat';
import { AssistantConversation } from './AssistantConversation';
import { AssistantMessage } from './AssistantMessage';
import { AuditLog } from './AuditLog';
import { BackupCode } from './BackupCode';
import { Connector } from './Connector';
import { Contract } from './Contract';
import { ContractExtractJob } from './ContractExtractJob';
import { ContractFile } from './ContractFile';
import { ContractReminder } from './ContractReminder';
import { Counter, ensureSequenceAtLeast, nextSequence, resetSequence } from './Counter';
import { Department } from './Department';
import { DiscoveryEvent } from './DiscoveryEvent';
import { Employee } from './Employee';
import { EncryptionRequestId } from './EncryptionRequestId';
import { EncryptionSession } from './EncryptionSession';
import { ExecutionEvidence } from './ExecutionEvidence';
import { ExecutionTask } from './ExecutionTask';
import { ImportBatch } from './ImportBatch';
import { Integration } from './Integration';
import { IntegrationOauthState } from './IntegrationOauthState';
import { Invite } from './Invite';
import { Invoice } from './Invoice';
import { JobLock } from './JobLock';
import { LoginChallenge } from './LoginChallenge';
import { Membership } from './Membership';
import { Merchant } from './Merchant';
import { MetricSnapshot } from './MetricSnapshot';
import { Notification } from './Notification';
import { NotificationPreference } from './NotificationPreference';
import { PasswordReset } from './PasswordReset';
import { PendingSignup } from './PendingSignup';
import { PlatformImpersonation } from './PlatformImpersonation';
import { Recommendation } from './Recommendation';
import { RenewalDecision } from './RenewalDecision';
import { RenewalQuote } from './RenewalQuote';
import { RenewalReminder } from './RenewalReminder';
import { Saving } from './Saving';
import { ScheduledReport } from './ScheduledReport';
import { SeatRequest } from './SeatRequest';
import { Session } from './Session';
import { SpendRecord } from './SpendRecord';
import { Subscription } from './Subscription';
import { SupportTicket } from './SupportTicket';
import { UnmatchedAccount } from './UnmatchedAccount';
import { UsageDaily, UsageViewState } from './UsageDaily';
import { UsageEvent } from './UsageEvent';
import { User } from './User';
import { UserAvatar } from './UserAvatar';
import { UserIdentity } from './UserIdentity';
import { Vendor } from './Vendor';
import { VendorInvoice } from './VendorInvoice';

export const ALL_MODELS = [
  Merchant,
  User,
  Membership,
  Session,
  LoginChallenge,
  BackupCode,
  PendingSignup,
  PasswordReset,
  Department,
  Employee,
  UnmatchedAccount,
  Vendor,
  App,
  AppSeat,
  SeatRequest,
  Contract,
  ContractFile,
  ContractExtractJob,
  ContractReminder,
  SpendRecord,
  Saving,
  Connector,
  AuditLog,
  Notification,
  Approval,
  ApprovalEvent,
  ApprovalChainStep,
  ExecutionTask,
  ExecutionEvidence,
  Recommendation,
  Subscription,
  AssistantConversation,
  AssistantMessage,
  Application,
  DiscoveryEvent,
  UsageEvent,
  UsageDaily,
  UsageViewState,
  RenewalDecision,
  RenewalReminder,
  Integration,
  ImportBatch,
  IntegrationOauthState,
  Invoice,
  MetricSnapshot,
  VendorInvoice,
  RenewalQuote,
  Anomaly,
  AlertRule,
  AlertDelivery,
  AlertDigestItem,
  NotificationPreference,
  ScheduledReport,
  EncryptionSession,
  EncryptionRequestId,
  PlatformImpersonation,
  Counter,
  JobLock,
  SupportTicket,
  Invite,
  UserIdentity,
  UserAvatar,
] as const;

export async function syncAllIndexes(): Promise<void> {
  for (const M of ALL_MODELS) {
    await M.syncIndexes();
  }
}

export {
  connectDb,
  disconnectDb,
  pingDb,
  Counter,
  nextSequence,
  resetSequence,
  ensureSequenceAtLeast,
  JobLock,
  EncryptionSession,
  EncryptionRequestId,
  PlatformImpersonation,
  Merchant,
  User,
  Membership,
  Session,
  LoginChallenge,
  BackupCode,
  PendingSignup,
  PasswordReset,
  Department,
  Employee,
  UnmatchedAccount,
  Vendor,
  App,
  AppSeat,
  SeatRequest,
  Contract,
  ContractFile,
  ContractReminder,
  ContractExtractJob,
  SpendRecord,
  Saving,
  Connector,
  AuditLog,
  Notification,
  Approval,
  ApprovalEvent,
  ApprovalChainStep,
  ExecutionTask,
  ExecutionEvidence,
  Recommendation,
  Subscription,
  AssistantConversation,
  AssistantMessage,
  Application,
  DiscoveryEvent,
  UsageEvent,
  UsageDaily,
  UsageViewState,
  RenewalDecision,
  RenewalReminder,
  Integration,
  ImportBatch,
  IntegrationOauthState,
  Invoice,
  MetricSnapshot,
  VendorInvoice,
  RenewalQuote,
  Anomaly,
  AlertRule,
  AlertDelivery,
  AlertDigestItem,
  NotificationPreference,
  ScheduledReport,
  SupportTicket,
  Invite,
  UserIdentity,
  UserAvatar,
};
