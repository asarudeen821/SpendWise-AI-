import type { Request } from 'express';
import { env } from '../config/env';
import { EXCLUDED_PREFIXES } from './encryption.constants';
import type { EncryptionPolicy } from './encryption.types';

const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export const requestPath = (req: Request): string => req.originalUrl.split('?')[0];

export const isExcluded = (path: string): boolean => EXCLUDED_PREFIXES.some((p) => matches(path, p));

export const requiredPrefixes = (): string[] =>
  (env.ENC_REQUIRED_PREFIXES ?? '').split(',').map((p) => p.trim()).filter(Boolean);

/** REQUIRED / OPTIONAL / DISABLED for one path. Read per request, so a restart is the only thing needed to change it. */
export function policyFor(path: string): EncryptionPolicy {
  if (env.ENC_POLICY === 'DISABLED') return 'DISABLED';
  if (env.ENC_POLICY === 'REQUIRED') return 'REQUIRED';
  return requiredPrefixes().some((p) => matches(path, p)) ? 'REQUIRED' : 'OPTIONAL';
}

export const utilityApiEnabled = (): boolean => (env.ENC_UTILITY_API ?? (env.NODE_ENV === 'production' ? 'off' : 'on')) === 'on';
