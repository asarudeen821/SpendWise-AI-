// The only file that reads import.meta.env. Values come from .env / .env.local (see .env.example).
const vars = import.meta.env;

export const env = {
  isDev: vars.DEV,
  isTest: vars.MODE === 'test',
  /** Mock the API in the browser. On by default in dev until the backend is ready. */
  enableMsw: vars.DEV && vars.VITE_ENABLE_MSW !== 'false',
  /** Path every API call goes to. Same origin; the dev server proxy or MSW answers it. */
  apiBase: vars.VITE_API_BASE ?? '/api',
  /** Encrypt API calls (needs ENC_POLICY on the server; see the backend's docs/api-encryption.md). Off by default. */
  encryption: vars.VITE_ENCRYPTION === 'on',
  /** Public domain shown in company links, as in spendwise.app/m/acme. */
  appDomain: vars.VITE_APP_DOMAIN ?? 'spendwise.app',
  supportEmail: vars.VITE_SUPPORT_EMAIL ?? 'support@spendwise.app',
  /** The public website, linked from the signed-out page. */
  websiteUrl: vars.VITE_WEBSITE_URL ?? 'https://spendwise.ai',
  statusPageUrl: vars.VITE_STATUS_PAGE_URL ?? 'https://status.spendwise.app',
} as const;
