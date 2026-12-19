import { ApiError } from '@/api/api';

/** The server's own words for a 4xx; our fallback for anything else (network, 5xx). */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.message) {
    return error.message;
  }
  return fallback;
}
