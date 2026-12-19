import { z } from "zod";
import { findUserByEmail } from "@/server/accounts";
import { getDb } from "@/server/db";
import { clientIp, emailSchema, handle, json, rateLimit, readBody } from "@/server/http";
import { issueOtp } from "@/server/otp";

const schema = z.object({
  email: emailSchema,
  purpose: z.enum(["login", "register", "reset"], { error: "Unknown request." }),
});

/** Sends (or re-sends) a one-time code. Works for any valid email address. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    rateLimit(`otp:${clientIp(request)}`, 20, 15 * 60_000, "Too many code requests. Please wait a few minutes.");

    if (body.purpose === "reset") {
      const db = await getDb();
      const user = await findUserByEmail(db, body.email);
      if (!user) {
        // Same response either way, so the form can't be used to discover accounts.
        if (process.env.NODE_ENV !== "production") {
          console.info(`[auth] password reset requested for ${body.email}, but no account exists — no email sent.`);
        }
        return json(await issueOtp(body.email, "reset", undefined, { send: false }));
      }
    }

    return json(await issueOtp(body.email, body.purpose));
  });
}
