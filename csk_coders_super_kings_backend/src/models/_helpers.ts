import crypto from 'crypto';
import mongoose, { Schema, type HydratedDocument, type Model, type SchemaDefinition, type SchemaOptions } from 'mongoose';

export type Doc<T> = HydratedDocument<T>;

const normalizeIdFilter = (filter: Record<string, unknown> | undefined) => {
  if (!filter || typeof filter !== 'object') return;
  if ('id' in filter && !('_id' in filter)) {
    filter._id = filter.id;
    delete filter.id;
  }
};

/**
 * Creates a Mongoose schema with UUID string `_id`, `id` virtual getter/setter,
 * JSON/Object transform exposing `id` instead of `_id`/`__v`, and optional timestamps.
 */
export function createSchema<T extends object>(
  definition: SchemaDefinition<T>,
  opts: {
    collection: string;
    timestamps?: boolean | { createdAt?: string | boolean; updatedAt?: string | boolean };
  },
): Schema<T> {
  const fullDef = {
    _id: { type: String, default: () => crypto.randomUUID() },
    ...definition,
  } as SchemaDefinition<T>;

  const transform = (_doc: unknown, ret: Record<string, unknown>) => {
    if (ret._id !== undefined) {
      ret.id = ret._id;
      delete ret._id;
    }
    delete ret.__v;
    return ret;
  };

  const schemaOpts: SchemaOptions<T> = {
    collection: opts.collection,
    id: false,
    timestamps: opts.timestamps === undefined ? true : opts.timestamps,
    toJSON: { virtuals: true, transform },
    toObject: { virtuals: true, transform },
  };

  const schema = new Schema<T>(fullDef, schemaOpts as never);

  schema
    .virtual('id')
    .get(function (this: { _id: string }) {
      return this._id;
    })
    .set(function (this: { _id: string }, v: string) {
      this._id = v;
    });

  for (const op of ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'countDocuments', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany'] as const) {
    schema.pre(op, function () {
      normalizeIdFilter(this.getFilter());
    });
  }

  return schema as unknown as Schema<T>;
}

/** Gets or registers a Mongoose model cleanly (safe across hot reloads and Jest isolateModules). */
export function getOrCreateModel<T extends object>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

/** Converts a `.lean()` result's `_id` to `id`. */
export function mapId<T extends { _id?: unknown; id?: string }>(doc: T): Omit<T, '_id'> & { id: string } {
  const { _id, ...rest } = doc as Record<string, unknown>;
  return { ...rest, id: String(_id ?? (doc as { id?: unknown }).id ?? '') } as Omit<T, '_id'> & { id: string };
}

export const uuidType = { type: String, required: false, default: null } as const;
export const uuidRequired = { type: String, required: true } as const;
