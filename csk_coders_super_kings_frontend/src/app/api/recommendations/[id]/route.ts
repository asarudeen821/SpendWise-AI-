import { z } from "zod";
import { handle, json, readBody } from "@/server/http";
import { idParam } from "@/server/schemas";
import { requireSession } from "@/server/session";
import { dismissRecommendation, routeRecommendation } from "@/server/workspace";

const schema = z.object({ action: z.enum(["route", "dismiss"], { error: "Unknown action." }) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = idParam.parse((await params).id);
    const body = await readBody(request, schema);
    const session = await requireSession();
    const result =
      body.action === "route"
        ? await routeRecommendation(session, id)
        : await dismissRecommendation(session, id);
    return json(result);
  });
}
