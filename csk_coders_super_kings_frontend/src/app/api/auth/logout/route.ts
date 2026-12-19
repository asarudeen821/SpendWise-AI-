import { deleteDemoWorkspace } from "@/server/demo";
import { assertSameOrigin, handle, json } from "@/server/http";
import { destroySession, getSession } from "@/server/session";

export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const session = await getSession();
    await destroySession();
    // A demo is private to one visitor: leaving it deletes it straight away.
    if (session?.tenant.isDemo) await deleteDemoWorkspace(session.tenant.id);
    return json({ ok: true });
  });
}
