import { handle, json } from "@/server/http";
import { requireSession } from "@/server/session";
import { loadSnapshot } from "@/server/workspace";

export async function GET() {
  return handle(async () => {
    const session = await requireSession();
    return json(await loadSnapshot(session.tenant.id));
  });
}
