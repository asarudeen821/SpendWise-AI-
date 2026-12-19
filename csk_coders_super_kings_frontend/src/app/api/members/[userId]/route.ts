import { z } from "zod";
import { changeMemberRole, removeMember } from "@/server/accounts";
import { assertSameOrigin, handle, json, readBody } from "@/server/http";
import { idParam, roleSchema } from "@/server/schemas";
import { requireSession } from "@/server/session";

const schema = z.object({ role: roleSchema });

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  return handle(async () => {
    const userId = idParam.parse((await params).userId);
    const body = await readBody(request, schema);
    const session = await requireSession();
    return json({ members: await changeMemberRole(session, userId, body.role) });
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const userId = idParam.parse((await params).userId);
    const session = await requireSession();
    return json({ members: await removeMember(session, userId) });
  });
}
