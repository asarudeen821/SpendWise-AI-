import { z } from "zod";
import { defaultTenantFor, ensureVerifiedUser, findUserByEmail } from "@/server/accounts";
import { getDb } from "@/server/db";
import { clientIp, emailSchema, handle, HttpError, json, rateLimit, readBody } from "@/server/http";
import { issueOtp } from "@/server/otp";
import { fakePasswordCheck, verifyPassword } from "@/server/security";
import { createSession } from "@/server/session";
import type { LoginResponse } from "@/types/workspace";

const schema = z.object({
  email: emailSchema,
  password: z.string({ error: "Enter your password." }).min(1, "Enter your password.").max(128),
});

const WRONG = "That email and password don't match. Try again or sign in with an email code.";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    rateLimit(
      `login:${body.email}:${clientIp(request)}`,
      8,
      15 * 60_000,
      "Too many sign-in attempts. Wait a few minutes, or sign in with an email code."
    );

    const db = await getDb();
    const user = await findUserByEmail(db, body.email);
    if (!user || !user.password_hash) {
      await fakePasswordCheck();
      throw new HttpError(401, WRONG);
    }
    if (!(await verifyPassword(body.password, user.password_hash))) {
      throw new HttpError(401, WRONG);
    }

    // Password is right but the address was never confirmed: confirm it first.
    if (!user.email_verified_at) {
      const ticket = await issueOtp(body.email, "login");
      return json({ ok: true, verify: ticket } satisfies LoginResponse);
    }

    const tenantId = (await defaultTenantFor(db, user.id)) ?? (await ensureVerifiedUser(body.email)).tenantId;
    await createSession(db, user.id, tenantId, request.headers.get("user-agent"));
    return json({ ok: true } satisfies LoginResponse);
  });
}
