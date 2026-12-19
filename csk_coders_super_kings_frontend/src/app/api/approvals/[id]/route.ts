import { z } from "zod";
import { handle, json, readBody } from "@/server/http";
import { idParam } from "@/server/schemas";
import { requireSession } from "@/server/session";
import { decideApproval } from "@/server/workspace";

const schema = z.object({
  action: z.enum(["approve", "reject"], { error: "Unknown action." }),
  note: z.string().trim().max(500, "Keep the note under 500 characters.").optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = idParam.parse((await params).id);
    const body = await readBody(request, schema);
    const session = await requireSession();
    return json(await decideApproval(session, id, body.action, body.note));
  });
}
