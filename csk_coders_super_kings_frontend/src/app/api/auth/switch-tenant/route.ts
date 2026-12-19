import { z } from "zod";
import { getDb } from "@/server/db";
import { handle, HttpError, json, readBody } from "@/server/http";
import { requireSession } from "@/server/session";

const schema = z.object({ tenantId: z.string().min(1).max(120) });

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, schema);
    const session = await requireSession();
    const db = await getDb();
    const { rows } = await db.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM memberships WHERE user_id = $1 AND tenant_id = $2`,
      [session.user.id, body.tenantId]
    );
    if (!rows[0]) throw new HttpError(403, "You don't have access to that workspace.");
    await db.query(`UPDATE sessions SET tenant_id = $2 WHERE id = $1`, [session.sessionId, body.tenantId]);
    return json({ ok: true });
  });
}
