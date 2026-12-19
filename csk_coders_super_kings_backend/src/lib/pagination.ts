import type { HydratedDocument, Model, QueryFilter } from 'mongoose';
import { z } from 'zod';
import { validation } from './errors';

export const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(300).optional(),
});

const encode = (createdAt: Date, id: string) =>
  Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');

function decode(cursor: string): { createdAt: Date; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime()) || typeof id !== 'string') throw new Error();
    return { createdAt, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

/** Keyset pagination, newest first: -> { rows, nextCursor }. */
export async function paginate<T extends object>(
  model: Model<T>,
  opts: { where?: QueryFilter<T>; limit: number; cursor?: string },
): Promise<{ rows: HydratedDocument<T>[]; nextCursor: string | null }> {
  const conditions: QueryFilter<T>[] = opts.where ? [opts.where] : [];
  if (opts.cursor) {
    const c = decode(opts.cursor);
    conditions.push({
      $or: [
        { createdAt: { $lt: c.createdAt } },
        { createdAt: c.createdAt, _id: { $lt: c.id } },
      ],
    } as QueryFilter<T>);
  }

  const filter = (conditions.length > 1 ? { $and: conditions } : conditions[0] ?? {}) as QueryFilter<T>;
  const found = await model
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(opts.limit + 1);

  const hasMore = found.length > opts.limit;
  const rows = hasMore ? found.slice(0, opts.limit) : found;
  const last = rows[rows.length - 1] as unknown as { createdAt?: Date; id: string } | undefined;
  return {
    rows,
    nextCursor: hasMore && last?.createdAt ? encode(last.createdAt, last.id) : null,
  };
}
