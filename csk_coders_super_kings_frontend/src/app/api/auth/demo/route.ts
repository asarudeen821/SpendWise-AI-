import { connection } from "next/server";
import { getDb } from "@/server/db";
import { createDemoWorkspace, DEMO_SESSION_HOURS, deleteDemoWorkspace, isDemoEnabled } from "@/server/demo";
import { assertSameOrigin, clientIp, handle, json, rateLimit } from "@/server/http";
import { createSession, destroySession, getSession } from "@/server/session";

/** Lets the sign-in page know whether to offer "Try the demo". */
export async function GET() {
  // Read the setting at request time, not once at build time.
  await connection();
  return json({ enabled: isDemoEnabled() });
}

/** One click: a fresh, private demo workspace and a 24-hour session in it. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    rateLimit(`demo:${clientIp(request)}`, 8, 60 * 60_000, "Too many demo workspaces from this network. Try again later.");

    // Switching from an earlier session: sign it out, and tidy up an old demo.
    const previous = await getSession();
    if (previous) {
      await destroySession();
      if (previous.tenant.isDemo) await deleteDemoWorkspace(previous.tenant.id);
    }

    const { userId, tenantId } = await createDemoWorkspace();
    const db = await getDb();
    await createSession(db, userId, tenantId, request.headers.get("user-agent"), { hours: DEMO_SESSION_HOURS });
    return json({ ok: true }, { status: 201 });
  });
}
