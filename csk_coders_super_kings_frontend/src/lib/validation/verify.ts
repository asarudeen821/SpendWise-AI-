import { z } from 'zod';
import type { Verify2faRequest } from '@/api/auth';

export const OTP_LENGTH = 6;

export type VerifyMode = 'app' | 'backup';

/**
 * One flat form for both modes (easier with React Hook Form);
 * only the field for the current mode is checked.
 */
export const verifySchema = z
  .object({
    mode: z.enum(['app', 'backup']),
    code: z.string(),
    backupCode: z.string(),
    trustDevice: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.mode === 'app' && !/^\d{6}$/.test(values.code)) {
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'Enter all 6 digits' });
    }
    if (values.mode === 'backup' && !values.backupCode.trim()) {
      ctx.addIssue({ code: 'custom', path: ['backupCode'], message: 'Enter a backup code' });
    }
  });

export type VerifyValues = z.infer<typeof verifySchema>;

/** Design board: "Don't ask again on this computer for 30 days" starts ticked. */
export const verifyDefaults: VerifyValues = {
  mode: 'app',
  code: '',
  backupCode: '',
  trustDevice: true,
};

/** Build the request so it carries either the app code or the backup code, never both. */
export function toVerifyRequest(values: VerifyValues, challengeId: string): Verify2faRequest {
  return values.mode === 'app'
    ? { challengeId, trustDevice: values.trustDevice, code: values.code }
    : { challengeId, trustDevice: values.trustDevice, backupCode: values.backupCode.trim() };
}
