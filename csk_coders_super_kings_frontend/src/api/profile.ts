import { api } from './api';
import type { Role } from './auth';

// Your profile (/profile). User-level: the same in every company, so the server ignores X-Merchant-Id.
// Shapes match the backend's /api/profile/* and /api/memberships/:merchantId exactly.

/** A photo, or initials on a coloured circle. */
export type Avatar =
  { kind: 'PHOTO'; url: string } | { kind: 'INITIALS'; initials: string; colour: string };

export const LANGUAGE_CODES = ['en', 'hi', 'ta', 'te', 'kn', 'mr', 'bn'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const SIGN_IN_PROVIDERS = ['google', 'microsoft'] as const;
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number];

export interface LinkedAccount {
  provider: SignInProvider;
  email: string | null;
  /** ISO time. */
  linkedAt: string;
}

/** A company you belong to, as Your profile lists it. */
export interface ProfileCompany {
  companyId: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  role: Role;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED';
  /**
   * True when you are the only Owner, so you can't leave until someone else is made an Owner.
   * Optional: without it the app learns this from the 422 LAST_OWNER answer to "Leave".
   */
  isLastOwner?: boolean;
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  phone: string | null;
  language: LanguageCode;
  avatar: Avatar;
  twoFactorOn: boolean;
  /** False for accounts that only sign in with Google or Microsoft. */
  hasPassword: boolean;
  providers: LinkedAccount[];
  companies: ProfileCompany[];
}

export type ProfileUpdate = Partial<{
  name: string;
  jobTitle: string | null;
  phone: string | null;
  language: LanguageCode;
}>;

/** A device that is signed in. */
export interface SignedInDevice {
  id: string;
  /** e.g. "Chrome on Windows". */
  device: string;
  browser: string | null;
  os: string | null;
  city: string | null;
  /** Masked, e.g. "203.0.113.x". */
  ip: string | null;
  /** ISO time the device was last active. */
  lastSeen: string;
  createdAt: string;
  /** The device you are using now. */
  current: boolean;
}

export interface TwoStepSetup {
  /** For typing into the app by hand when the QR code can't be scanned. */
  secret: string;
  otpauthUrl: string;
  /** The QR code as an SVG document. */
  qrSvg: string;
}

/** Error codes these endpoints answer with. */
export const PROFILE_ERROR = {
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  INVALID_CODE: 'INVALID_CODE',
  SETUP_NOT_STARTED: 'SETUP_NOT_STARTED',
  PASSWORD_NOT_SET: 'PASSWORD_NOT_SET',
  LAST_OWNER: 'LAST_OWNER',
  LAST_SIGN_IN_METHOD: 'LAST_SIGN_IN_METHOD',
  USE_SIGN_OUT: 'USE_SIGN_OUT',
  ALREADY_LINKED: 'ALREADY_LINKED',
  PROVIDER_NOT_CONFIGURED: 'PROVIDER_NOT_CONFIGURED',
} as const;

export const profileKeys = {
  profile: ['profile'] as const,
  sessions: ['profile', 'sessions'] as const,
};

/** The backend calls a company a merchant; the app calls it a company. */
type RawProfileCompany = Omit<ProfileCompany, 'companyId'> & {
  companyId?: string;
  merchantId?: string;
};
type RawProfile = Omit<Profile, 'companies'> & { companies: RawProfileCompany[] };

const normalizeProfile = ({ companies, ...rest }: RawProfile): Profile => ({
  ...rest,
  companies: companies.map(({ merchantId, ...company }) => ({
    ...company,
    companyId: company.companyId ?? merchantId ?? '',
    logoUrl: company.logoUrl ?? null,
  })),
});

export const getProfile = async () => normalizeProfile(await api<RawProfile>('/profile'));

export const updateProfile = async (body: ProfileUpdate) =>
  normalizeProfile(await api<RawProfile>('/profile', { method: 'PATCH', body }));

/** PNG, JPG or WebP, 5 MB at most. The server crops it to a square. */
export const uploadPhoto = (file: File) => {
  const form = new FormData();
  form.append('photo', file);
  return api<{ avatar: Avatar }>('/profile/avatar', { method: 'POST', body: form });
};

export const setInitialsAvatar = (body: { initials: string; colour: string }) =>
  api<{ avatar: Avatar }>('/profile/avatar', { method: 'POST', body });

/** Leave `current` out when the account has no password yet (sets one). */
export const changePassword = (body: { current?: string; new: string }) =>
  api<{ changed: true; otherSessionsRevoked: number }>('/profile/password', {
    method: 'POST',
    body,
  });

export const startTwoStepSetup = () =>
  api<TwoStepSetup>('/profile/2fa/setup', { method: 'POST', body: {} });

export const enableTwoStep = (body: { code: string }) =>
  api<{ twoFactorOn: true; backupCodes: string[] }>('/profile/2fa/enable', {
    method: 'POST',
    body,
  });

export const disableTwoStep = (body: { password: string }) =>
  api<{ twoFactorOn: false }>('/profile/2fa/disable', { method: 'POST', body });

export const newBackupCodes = (body: { password: string }) =>
  api<{ backupCodes: string[] }>('/profile/2fa/backup-codes', { method: 'POST', body });

/** Returns the URL to send the browser to; the provider then returns to /settings/profile. */
export const connectProvider = (provider: SignInProvider) =>
  api<{ url: string }>(`/profile/providers/${provider}/connect`, { method: 'POST', body: {} });

export const disconnectProvider = (provider: SignInProvider) =>
  api<void>(`/profile/providers/${provider}`, { method: 'DELETE' });

/** Max page size the API allows. Few people have more devices, so most get one page. */
export const SESSIONS_PAGE_SIZE = 100;

/** One page: this device first (first page only), then other devices, newest sign-in first. */
export const getSessions = (cursor: string | null = null) => {
  const query = new URLSearchParams({ limit: String(SESSIONS_PAGE_SIZE) });
  if (cursor) query.set('cursor', cursor);
  return api<{ items: SignedInDevice[]; nextCursor: string | null }>(`/profile/sessions?${query}`);
};

export const signOutDevice = (id: string) =>
  api<void>(`/profile/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const signOutOtherDevices = () =>
  api<{ revoked: number }>('/profile/sessions', { method: 'DELETE' });

export const leaveCompany = (companyId: string) =>
  api<void>(`/memberships/${encodeURIComponent(companyId)}`, { method: 'DELETE' });

/** How each sign-in provider is named on screen. */
export const PROVIDER_NAME: Record<SignInProvider, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
};
