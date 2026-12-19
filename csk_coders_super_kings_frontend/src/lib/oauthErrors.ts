/** What ?error= means when a provider's sign-in page sends the browser back (Integrations or onboarding). */
const OAUTH_ERROR: Record<string, string> = {
  invalid_state: 'The link expired. Try connecting again.',
  access_denied: 'Connecting was cancelled.',
  cancelled: 'Connecting was cancelled.',
  not_configured: 'This system cannot be connected here yet. Upload a file instead.',
  provider_failed: 'We could not finish connecting. Try again.',
};

export const oauthErrorText = (code: string) =>
  OAUTH_ERROR[code] ?? 'We could not finish connecting. Try again.';
