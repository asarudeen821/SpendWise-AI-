import { assertSameOrigin, handle, json, rateLimit } from "@/server/http";
import { requireSession } from "@/server/session";
import { syncConnectors } from "@/server/workspace";

export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const session = await requireSession();
    rateLimit(`sync:${session.tenant.id}`, 6, 60_000, "Connectors were synced a moment ago. Try again in a minute.");
    return json(await syncConnectors(session));
  });
}
