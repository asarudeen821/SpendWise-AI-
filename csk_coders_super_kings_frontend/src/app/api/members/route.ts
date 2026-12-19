import { z } from "zod";
import { inviteMember, listMembers } from "@/server/accounts";
import { appUrl, emailSchema, handle, json, rateLimit, readBody } from "@/server/http";
import { roleSchema } from "@/server/schemas";
import { requireSession } from "@/server/session";

export async function GET() {
  return handle(async () => {
    const session = await requireSession();
    return json({ members: await listMembers(session.tenant.id) });
  });
}

const inviteSchema = z.object({ email: emailSchema, role: roleSchema });

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, inviteSchema);
    const session = await requireSession();
    rateLimit(`invite:${session.tenant.id}`, 20, 60 * 60_000, "Too many invites in the last hour. Try again later.");
    const members = await inviteMember(session, body.email, body.role, appUrl(request));
    return json({ members }, { status: 201 });
  });
}
