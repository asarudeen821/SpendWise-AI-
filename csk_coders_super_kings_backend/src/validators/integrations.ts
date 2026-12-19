import { z } from 'zod';
import { INTEGRATION_KEYS } from '../lib/integrationsCatalog';
import { KIND_NAMES } from '../services/importPipeline.service';

export const integrationKeyParams = z.object({ key: z.enum(INTEGRATION_KEYS, { error: 'No such system' }) });

/**
 * API-key systems take { token }. Google and Microsoft send the person to their sign-in page when no token is given;
 * returnTo says which screen they come back to (only these two values: the redirect never takes a URL from the client).
 */
export const OAUTH_RETURN_TO = ['integrations', 'onboarding'] as const;
export type OAuthReturnTo = (typeof OAUTH_RETURN_TO)[number];
export const connectBody = z.strictObject({
  token: z.string().trim().min(8, 'Paste the full key').max(4000).optional(),
  returnTo: z.enum(OAUTH_RETURN_TO, { error: 'Come back to integrations or onboarding' }).optional(),
});

export const importKindParams = z.object({ kind: z.enum(KIND_NAMES, { error: 'Choose subscriptions, licences, people or invoices' }) });

export const oauthProviderParams = z.object({ provider: z.enum(['google', 'microsoft']) });
