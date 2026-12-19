import { z } from "zod";
import { handle, json, readBody } from "@/server/http";
import { requireSession } from "@/server/session";
import { resetWorkspace } from "@/server/workspace";

const schema = z.object({ mode: z.enum(["sample", "empty"], { error: "Choose sample or empty." }) });

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    const session = await requireSession();
    return json(await resetWorkspace(session, body.mode));
  });
}
