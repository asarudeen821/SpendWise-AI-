import { z } from "zod";
import { findUserByEmail } from "@/server/accounts";
import { getDb } from "@/server/db";
import {
  clientIp,
  emailSchema,
  handle,
  HttpError,
  json,
  passwordSchema,
  rateLimit,
  readBody,
} from "@/server/http";
import { issueOtp } from "@/server/otp";
import { hashPassword } from "@/server/security";

const schema = z.object({
  name: z.string({ error: "Enter your full name." }).trim().min(2, "Enter your full name.").max(80, "That name is too long."),
  email: emailSchema,
  company: z
    .string({ error: "Enter your company name." })
    .trim()
    .min(2, "Enter your company name.")
    .max(80, "That company name is too long."),
  password: passwordSchema,
});

/** Step 1 of sign-up: validate, then email a code. The account is created only after the code is confirmed. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    rateLimit(`register:${clientIp(request)}`, 10, 15 * 60_000, "Too many sign-up attempts. Please wait a few minutes.");

    const db = await getDb();
    const existing = await findUserByEmail(db, body.email);
    if (existing?.password_hash && existing.email_verified_at) {
      throw new HttpError(409, "An account with this email already exists. Sign in instead.", { code: "exists" });
    }

    const passwordHash = await hashPassword(body.password);
    const ticket = await issueOtp(body.email, "register", {
      name: body.name,
      company: body.company,
      passwordHash,
    });
    return json(ticket);
  });
}
