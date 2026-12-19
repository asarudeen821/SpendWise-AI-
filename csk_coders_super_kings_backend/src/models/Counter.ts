import mongoose, { Schema } from 'mongoose';
import { getOrCreateModel } from './_helpers';

export interface ICounter {
  _id: string;
  seq: number;
}

const schema = new Schema<ICounter>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: 'counters' },
);

export const Counter = getOrCreateModel<ICounter>('Counter', schema);

/**
 * Atomically returns the next integer in a named sequence (e.g. approval_number_seq,
 * execution_number_seq, support_ticket_no_seq), initializing at `startAt - 1` if missing.
 */
export async function nextSequence(name: string, startAt = 1001): Promise<number> {
  try {
    await Counter.create({ _id: name, seq: startAt - 1 });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code !== 11000) throw err;
  }
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { returnDocument: 'after' }).lean();
  return doc!.seq;
}

export async function resetSequence(name: string, startAt = 1001): Promise<void> {
  await Counter.findOneAndUpdate({ _id: name }, { $set: { seq: startAt - 1 } }, { upsert: true });
}

export async function ensureSequenceAtLeast(name: string, minNext: number): Promise<void> {
  const existing = await Counter.findById(name).lean();
  if (!existing || existing.seq < minNext - 1) {
    await Counter.findOneAndUpdate({ _id: name }, { $set: { seq: minNext - 1 } }, { upsert: true });
  }
}

export { mongoose };
