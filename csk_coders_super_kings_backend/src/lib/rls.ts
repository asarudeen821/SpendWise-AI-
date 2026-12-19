import { pingDb } from '../config/database';

/** Verifies MongoDB is reachable and responsive at startup. */
export async function checkDbReady(): Promise<boolean> {
  try {
    await pingDb();
    return true;
  } catch {
    return false;
  }
}
