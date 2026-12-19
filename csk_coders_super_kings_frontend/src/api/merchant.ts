import type { CurrencyCode } from '@/lib/companyOptions';
import type { BrandColour, TimeZone } from '@/lib/onboardingOptions';
import { api } from './api';

/** Company-wide settings. The API path says "merchant"; the screen always says "company". */
export interface CompanySettings {
  name: string;
  logoUrl: string | null;
  brandColour: BrandColour;
  currency: CurrencyCode;
  timeZone: TimeZone;
  /** 1 = January … 12 = December. */
  fyStartMonth: number;
}

export type CompanySettingsUpdate = Omit<CompanySettings, 'logoUrl'>;

export const companyKeys = {
  settings: (companyId: string) => ['company-settings', companyId] as const,
};

export const getCompanySettings = () => api<CompanySettings>('/merchant');

export const updateCompanySettings = (body: CompanySettingsUpdate) =>
  api<CompanySettings>('/merchant', { method: 'PATCH', body });

export function uploadLogo(file: File) {
  const body = new FormData();
  body.append('file', file);
  return api<{ logoUrl: string }>('/merchant/logo', { method: 'POST', body });
}

export const removeLogo = () => api<void>('/merchant/logo', { method: 'DELETE' });
