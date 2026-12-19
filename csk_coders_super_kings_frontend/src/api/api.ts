import { API_BASE, paths } from '@/lib/paths';
import { session, type SignedInPayload } from '@/lib/session';
import { staffView } from '@/lib/staffView';
import { env } from '@/lib/env';
import { secureFetch } from '@/security/secureFetch';
import { normalizeSession } from './normalize';

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  /** Sent as JSON. */
  body?: unknown;
  /** Don't try refresh-and-retry on 401. Used by /auth/login and /auth/refresh. */
  skipAuthRetry?: boolean;
}

interface ErrorBody {
  message?: string;
  code?: string;
  fields?: Record<string, string>;
  error?: { message?: string; code?: string; fields?: Record<string, string> };
}

/** Every failed request throws this, so callers can check status and code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** Per-field messages on a 400, e.g. { message: 'Tell us a little more (at least 10 characters)' }. */
  readonly fields: Record<string, string> | undefined;

  constructor(status: number, message: string, code?: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Swappable so tests can check the redirect without leaving the page. */
export const authEvents = {
  onSessionExpired: () => window.location.assign(paths.signedOutExpired),
  onStaffViewEnded: () => window.location.assign(paths.platform),
};

let refreshing: Promise<boolean> | null = null;

/**
 * fetch wrapper for /api: adds the access token and company header,
 * and on a 401 refreshes the session once and retries the request.
 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  return parse<T>(await request(path, options));
}

/**
 * Like api(), but hands back the raw Response so the caller can read it as a stream.
 * Non-2xx answers still throw ApiError (their body is read as JSON).
 */
export async function apiStream(path: string, options: ApiOptions = {}): Promise<Response> {
  const res = await request(path, options);
  if (!res.ok) await parse<never>(res);
  return res;
}

/** Sends the request; on a 401 refreshes the session once and resends it. */
async function request(path: string, options: ApiOptions): Promise<Response> {
  const res = await send(path, options);
  if (res.status !== 401 || options.skipAuthRetry) return res;

  // The read-only token can't be refreshed: the view has ended (expired), so go back to the console
  if (viewFor(path)) {
    staffView.end();
    authEvents.onStaffViewEnded();
    throw new ApiError(401, 'The read-only view has ended.', 'READ_ONLY_ENDED');
  }

  // Requests that fail together share one refresh call
  refreshing ??= refreshSession().finally(() => {
    refreshing = null;
  });

  if (await refreshing) return send(path, options);

  session.clear();
  authEvents.onSessionExpired();
  throw new ApiError(401, 'Your session has expired. Sign in again.', 'SESSION_EXPIRED');
}

async function refreshSession(): Promise<boolean> {
  try {
    const data = await api<SignedInPayload>('/auth/refresh', {
      method: 'POST',
      skipAuthRetry: true,
    });
    session.signIn(normalizeSession(data));
    return true;
  } catch {
    return false;
  }
}

/** A staff read-only view sends its own token and company, except to the staff console's own API. */
const viewFor = (path: string) => (path.startsWith('/platform') ? null : staffView.get());

function send(path: string, { body, skipAuthRetry, headers, ...init }: ApiOptions) {
  const allHeaders = new Headers(headers);
  const view = viewFor(path);
  const token = view ? view.token : session.getAccessToken();
  const companyId = view ? view.companyId : session.getCompanyId();
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  if (token) allHeaders.set('Authorization', `Bearer ${token}`);
  if (companyId) allHeaders.set('X-Merchant-Id', companyId);
  // FormData sets its own multipart Content-Type (with the boundary); a type the caller set is kept
  if (body !== undefined && !isFormData && !allHeaders.has('Content-Type')) {
    allHeaders.set('Content-Type', 'application/json');
  }

  const url = `${window.location.origin}${API_BASE}${path}`;
  const requestInit: RequestInit = {
    ...init,
    headers: allHeaders,
    credentials: 'include', // the refresh token travels as an httpOnly cookie
    body: body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body),
  };
  // Opt-in API encryption (VITE_ENCRYPTION=on), for every call: signed-in ones use the user's session, signed-out
  // ones (sign-in, sign-up, password reset) an anonymous one. Login / refresh never use the (maybe stale) token's session.
  return env.encryption
    ? secureFetch(url, requestInit, skipAuthRetry ? null : (token ?? null))
    : fetch(url, requestInit);
}

/** For files the server sends as text, such as CSV templates. */
export async function apiText(path: string): Promise<string> {
  const res = await send(path, {});
  if (!res.ok) await parse<never>(res); // throws ApiError
  return res.text();
}

/** For files the server sends as bytes, such as a contract to preview. Refreshes the session once on a 401, like api(). */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await request(path, {});
  if (!res.ok) await parse<never>(res); // throws ApiError
  return res.blob();
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data: unknown = text ? safeJson(text) : undefined;

  if (!res.ok) {
    // Flat { message, code } (mock) or the backend's { error: { code, message } }
    const body = (data ?? {}) as ErrorBody;
    const { message, code, fields } = body.error ?? body;
    throw new ApiError(res.status, message ?? res.statusText, code, fields);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
