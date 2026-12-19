import { listTenantsFor } from "@/server/accounts";
import { handle, json } from "@/server/http";
import { clearSessionCookie, getSession } from "@/server/session";
import type { MeResponse, SignedOutResponse } from "@/types/workspace";

/**
 * Who is signed in. "Not signed in" is a normal answer here (the sign-in pages ask
 * on every load), so it returns 200 rather than 401 to keep browser consoles clean.
 */
export async function GET() {
  return handle(async () => {
    const session = await getSession();
    if (!session) {
      await clearSessionCookie();
      return json({ authenticated: false } satisfies SignedOutResponse);
    }
    const body: MeResponse = {
      authenticated: true,
      user: session.user,
      role: session.role,
      isOwner: session.isOwner,
      tenant: session.tenant,
      tenants: await listTenantsFor(session.user.id),
    };
    return json(body);
  });
}
