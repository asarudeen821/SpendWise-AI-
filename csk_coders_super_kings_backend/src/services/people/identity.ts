import type { TenantDb } from '../../lib/tenant';
import { Department, Employee, UnmatchedAccount } from '../../models';

export interface Account {
  email?: string | null;
  name?: string | null;
  team?: string | null;
}

export type AccountSource = 'USAGE_IMPORT' | 'CONNECTOR' | 'SIGN_IN' | 'HR_IMPORT';

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
export const accountKey = (a: Account) => `${norm(a.email)}|${norm(a.name)}|${norm(a.team)}`;

export async function matchPeople(db: TenantDb, accounts: Account[], source: AccountSource): Promise<Map<string, string>> {
  const unique = [...new Map(accounts.map((a) => [accountKey(a), a])).values()];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;

  const [employees, departments] = await Promise.all([
    db.find(Employee).select('_id email aliases name departmentId').lean(),
    db.find(Department).select('_id name').lean(),
  ]);

  const byEmail = new Map<string, string>();
  const byAlias = new Map<string, string>();
  const deptName = new Map(departments.map((d) => [d._id, norm(d.name)]));
  const nameTeamHits = new Map<string, string[]>();

  for (const e of employees) {
    const em = norm(e.email);
    if (em) byEmail.set(em, e._id);
    for (const al of e.aliases ?? []) {
      const a = norm(al);
      if (a && !byAlias.has(a)) byAlias.set(a, e._id);
    }
    const dName = e.departmentId ? deptName.get(e.departmentId) : '';
    if (norm(e.name) && dName) {
      const k = `${norm(e.name)}|${dName}`;
      const list = nameTeamHits.get(k) ?? [];
      list.push(e._id);
      nameTeamHits.set(k, list);
    }
  }

  const byNameTeam = new Map<string, string>();
  for (const [k, ids] of nameTeamHits) {
    if (ids.length === 1) byNameTeam.set(k, ids[0]);
  }

  const misses: Account[] = [];
  for (const a of unique) {
    const id = byEmail.get(norm(a.email)) ?? byAlias.get(norm(a.email)) ?? byNameTeam.get(`${norm(a.name)}|${norm(a.team)}`);
    if (id) out.set(accountKey(a), id);
    else misses.push(a);
  }
  if (misses.length) await recordUnmatched(db, misses, source);
  return out;
}

async function recordUnmatched(db: TenantDb, misses: Account[], source: AccountSource) {
  const rows = misses.filter((a) => norm(a.email) || norm(a.name));
  if (!rows.length) return;
  const now = new Date();

  for (const a of rows) {
    const email = (a.email ?? '').trim() || null;
    const name = (a.name ?? '').trim() || null;
    const team = (a.team ?? '').trim() || null;
    const emailKey = norm(email);
    const nameKey = norm(name);

    const update: Record<string, unknown> = {
      $set: { lastSeenAt: now, ...(team ? { team } : {}) },
      $inc: { timesSeen: 1 },
      $setOnInsert: { merchantId: db.merchantId, source, email, name, emailKey, nameKey, firstSeenAt: now, ...(team ? {} : { team: null }) },
    };
    await UnmatchedAccount.findOneAndUpdate(
      { merchantId: db.merchantId, source, emailKey, nameKey },
      update,
      { upsert: true },
    );
  }
}

export async function listUnmatched(db: TenantDb, q: { limit: number; cursor?: string }) {
  const offset = q.cursor && /^o:\d{1,6}$/.test(q.cursor) ? Number(q.cursor.slice(2)) : 0;
  const rows = await db
    .find(UnmatchedAccount)
    .sort({ lastSeenAt: -1, _id: 1 })
    .skip(offset)
    .limit(q.limit + 1)
    .lean();
  const hasMore = rows.length > q.limit;
  return {
    items: rows.slice(0, q.limit).map((r) => ({
      id: r._id,
      source: r.source,
      email: r.email,
      name: r.name,
      team: r.team,
      firstSeenAt: new Date(r.firstSeenAt).toISOString(),
      lastSeenAt: new Date(r.lastSeenAt).toISOString(),
      timesSeen: Number(r.timesSeen),
    })),
    nextCursor: hasMore ? `o:${offset + q.limit}` : null,
  };
}
