import type { Role } from '../models/Membership';
import type { TenantDb } from '../lib/tenant';
import type { EncryptionContext } from '../security/encryption.types';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      /** Set by requestDecryption when the request arrived encrypted; responseEncryption then encrypts the answer. */
      encryption?: EncryptionContext;
      /** Set by the auth middleware. */
      user: { id: string; email: string; isPlatformAdmin: boolean; sessionId: string };
      /** Set by auth for a staff read-only token: the one company it may read, and the token id. */
      impersonation?: { merchantId: string; jti: string };
      /** Set by the tenant middleware (from a verified Membership, never from the body). */
      merchantId: string;
      role: Role;
      db: TenantDb;
      /**
       * Set by the tenant middleware: commits req.db now and gives its connection back to the pool.
       * For long responses (the assistant's stream) once their checks are done; req.db can't be used after.
       */
      releaseDb: () => Promise<void>;
      /** Set by optionalCompany: the verified X-Merchant-Id on user-level routes, or null. */
      supportMerchantId?: string | null;
      /** Set by the validate middleware. */
      valid: { body?: any; query?: any; params?: any };
    }
  }
}

export {};
