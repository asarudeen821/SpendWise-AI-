import type { InviteRole } from '@/lib/onboardingOptions';
import { api } from './api';

export interface Invite {
  email: string;
  role: InviteRole;
}

export interface InviteResult {
  sent: Invite[];
  rejected: { email: string; reason: string }[];
}

export const sendInvites = (invites: Invite[]) =>
  api<InviteResult>('/invites', { method: 'POST', body: { invites } });
