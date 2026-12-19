import { AsyncLocalStorage } from 'async_hooks';
import type { HydratedDocument, Model, QueryFilter, UpdateQuery } from 'mongoose';

export interface TenantCtx {
  merchantId: string;
}

const storage = new AsyncLocalStorage<TenantCtx>();

/** The tenant context of the current request / withTenant() call, if any. */
export const currentTenant = () => storage.getStore();
export const runInTenant = <T>(ctx: TenantCtx, fn: () => T) => storage.run(ctx, fn);

/**
 * Handle given to handlers as req.db. Enforces tenant isolation (`merchantId`) on every query,
 * insert, update, and delete in MongoDB.
 */
export class TenantDb {
  constructor(public readonly merchantId: string) {}

  scope<T>(filter: QueryFilter<T> = {}): QueryFilter<T> {
    return { ...filter, merchantId: this.merchantId } as QueryFilter<T>;
  }

  /** Create a document; merchantId is always forced to the tenant, never taken from input. */
  create<T extends object>(model: Model<T>, values: Record<string, unknown>): Promise<HydratedDocument<T>> {
    return model.create({ ...values, merchantId: this.merchantId } as never);
  }

  insertMany<T extends object>(model: Model<T>, docs: Record<string, unknown>[], ordered = true) {
    return model.insertMany(
      docs.map((d) => ({ ...d, merchantId: this.merchantId })),
      { ordered },
    );
  }

  find<T extends object>(model: Model<T>, filter: QueryFilter<T> = {}) {
    return model.find(this.scope(filter));
  }

  findOne<T extends object>(model: Model<T>, filter: QueryFilter<T> = {}) {
    return model.findOne(this.scope(filter));
  }

  findById<T extends object>(model: Model<T>, id: string) {
    return model.findOne(this.scope({ _id: id } as QueryFilter<T>));
  }

  count<T extends object>(model: Model<T>, filter: QueryFilter<T> = {}) {
    return model.countDocuments(this.scope(filter));
  }

  updateOne<T extends object>(model: Model<T>, filter: QueryFilter<T>, update: UpdateQuery<T>) {
    return model.updateOne(this.scope(filter), update);
  }

  updateMany<T extends object>(model: Model<T>, filter: QueryFilter<T>, update: UpdateQuery<T>) {
    return model.updateMany(this.scope(filter), update);
  }

  deleteOne<T extends object>(model: Model<T>, filter: QueryFilter<T>) {
    return model.deleteOne(this.scope(filter));
  }

  deleteMany<T extends object>(model: Model<T>, filter: QueryFilter<T>) {
    return model.deleteMany(this.scope(filter));
  }

  findOneAndUpdate<T extends object>(
    model: Model<T>,
    filter: QueryFilter<T>,
    update: UpdateQuery<T>,
    opts: { new?: boolean; upsert?: boolean; returnDocument?: 'before' | 'after' } = {},
  ) {
    const { new: returnNew, ...rest } = opts;
    return model.findOneAndUpdate(this.scope(filter), update, {
      ...rest,
      ...(returnNew !== undefined && !rest.returnDocument ? { returnDocument: returnNew ? 'after' : 'before' } : {}),
    });
  }
}

/** Run fn inside a tenant context scoped to one company. For seeds, workers and tests. */
export async function withTenant<T>(merchantId: string, fn: (db: TenantDb) => Promise<T>): Promise<T> {
  return runInTenant({ merchantId }, () => fn(new TenantDb(merchantId)));
}
