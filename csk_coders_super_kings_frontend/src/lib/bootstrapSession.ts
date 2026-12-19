import { refresh } from '@/api/auth';
import { session } from './session';

let started: Promise<void> | null = null;

/**
 * Runs once at start-up: asks the server whether the refresh cookie is still valid.
 * Route guards wait while the status is 'checking', so signed-in users never see /login flash.
 */
export function bootstrapSession(): Promise<void> {
  started ??= refresh()
    .then((data) => session.signIn(data))
    .catch(() => session.clear());
  return started;
}
