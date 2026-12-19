import { z } from "zod";
import { handle, json, readBody } from "@/server/http";
import { idParam } from "@/server/schemas";
import { requireSession } from "@/server/session";
import { decideRenewal } from "@/server/workspace";

const schema = z.object({
  decision: z.enum(["Pending Review", "Renegotiate", "Renew As-Is", "Cancel"], { error: "Choose a decision." }),
  negotiationNote: z.string().trim().max(1000, "Keep the note under 1,000 characters.").optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = idParam.parse((await params).id);
    const body = await readBody(request, schema);
    const session = await requireSession();
    return json(await decideRenewal(session, id, body.decision, body.negotiationNote));
  });
}
