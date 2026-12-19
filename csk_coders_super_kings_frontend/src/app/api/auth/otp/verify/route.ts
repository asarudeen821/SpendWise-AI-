import { z } from "zod";
import { ensureVerifiedUser } from "@/server/accounts";
import { getDb } from "@/server/db";
import { clientIp, codeSchema, emailSchema, handle, HttpError, json, rateLimit, readBody } from "@/server/http";
import { consumeOtp } from "@/server/otp";
import { createSession } from "@/server/session";

const schema = z.object({
  email: emailSchema,
  purpose: z.enum(["login", "register"], { error: "Unknown request." }),
  code: codeSchema,
});

const registrationPayload = z.object({
  name: z.string().min(1),
  company: z.string().min(1),
  passwordHash: z.string().min(1),
});

/** Confirms a code and signs the person in (creating their account/workspace if needed). */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    rateLimit(`verify:${clientIp(request)}`, 30, 15 * 60_000, "Too many attempts. Please wait a few minutes.");

    const payload = await consumeOtp(body.email, body.purpose, body.code);

    let result: { userId: string; tenantId: string };
    if (body.purpose === "register") {
      const parsed = registrationPayload.safeParse(payload);
      if (!parsed.success) throw new HttpError(400, "Your sign-up has expired. Please fill in the form again.");
      result = await ensureVerifiedUser(body.email, parsed.data);
    } else {
      result = await ensureVerifiedUser(body.email);
    }

    const db = await getDb();
    await createSession(db, result.userId, result.tenantId, request.headers.get("user-agent"));
    return json({ ok: true });
  });
}
