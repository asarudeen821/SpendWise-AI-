import { z } from "zod";
import { handle, json, readBody } from "@/server/http";
import { idParam } from "@/server/schemas";
import { requireSession } from "@/server/session";
import { bulkReclaim, reclaimSeat } from "@/server/workspace";

const schema = z.object({ userId: z.string().min(1).max(120).optional() });

/** Reclaims one user's seat (when userId is given) or every idle seat on the subscription. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = idParam.parse((await params).id);
    const body = await readBody(request, schema);
    const session = await requireSession();
    const result = body.userId
      ? await reclaimSeat(session, id, body.userId)
      : await bulkReclaim(session, id);
    return json(result);
  });
}
