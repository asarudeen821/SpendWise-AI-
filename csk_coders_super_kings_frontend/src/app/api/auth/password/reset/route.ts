import { z } from "zod";
import { defaultTenantFor, ensureVerifiedUser, findUserByEmail } from "@/server/accounts";
import { getDb } from "@/server/db";
import {
  clientIp,
  codeSchema,
  emailSchema,
  handle,
  HttpError,
  json,
  passwordSchema,
  rateLimit,
  readBody,
} from "@/server/http";
import { consumeOtp } from "@/server/otp";
import { hashPassword } from "@/server/security";
import { createSession } from "@/server/session";

const schema = z.object({ email: emailSchema, code: codeSchema, password: passwordSchema });

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    rateLimit(`reset:${clientIp(request)}`, 15, 15 * 60_000, "Too many attempts. Please wait a few minutes.");

    await consumeOtp(body.email, "reset", body.code);

    const db = await getDb();
    const user = await findUserByEmail(db, body.email);
    if (!user) throw new HttpError(400, "This code has expired. Request a new one.");

    const passwordHash = await hashPassword(body.password);
    await db.query(
      `UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`,
      [user.id, passwordHash]
    );
    // A password reset signs out every other device.
    await db.query(`DELETE FROM sessions WHERE user_id = $1`, [user.id]);

    const tenantId = (await defaultTenantFor(db, user.id)) ?? (await ensureVerifiedUser(body.email)).tenantId;
    await createSession(db, user.id, tenantId, request.headers.get("user-agent"));
    return json({ ok: true });
  });
}
