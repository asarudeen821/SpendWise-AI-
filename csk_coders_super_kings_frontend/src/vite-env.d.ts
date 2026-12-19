/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_MSW?: string;
  readonly VITE_API_BASE?: string;
  readonly VITE_ENCRYPTION?: string;
  readonly VITE_APP_DOMAIN?: string;
  readonly VITE_SUPPORT_EMAIL?: string;
  readonly VITE_STATUS_PAGE_URL?: string;
  readonly VITE_WEBSITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
