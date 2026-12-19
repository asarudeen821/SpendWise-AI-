import { env } from '../config/env';
import { EncryptionRequestId, EncryptionSession } from '../models';
import { MAX_ACTIVE_SESSIONS_PER_USER } from '../security/encryption.constants';

/** Creates a session and revokes the user's oldest ones beyond the cap. */
export async function createEncryptionSession(input: {
  /** null = anonymous (before sign-in) */
  userId: string | null;
  merchantId: string | null;
  keyId: string;
  clientPublicKey: string;
}): Promise<EncryptionSession> {
  const ttlSeconds = input.userId
    ? env.ENC_SESSION_TTL_SECONDS
    : Math.min(env.ENC_SESSION_TTL_SECONDS, env.ENC_ANON_TTL_SECONDS);

  const session = await EncryptionSession.create({
    userId: input.userId,
    merchantId: input.merchantId,
    keyId: input.keyId,
    clientPublicKey: input.clientPublicKey,
    expiresAt: new Date(Date.now() + ttlSeconds * 1000),
  });

  if (!input.userId) return session;

  try {
    const live = await EncryptionSession.find({
      userId: input.userId,
      status: 'ACTIVE',
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .select('_id');

    const surplus = live.slice(MAX_ACTIVE_SESSIONS_PER_USER).map((s) => s._id);
    if (surplus.length) {
      await EncryptionSession.updateMany(
        { _id: { $in: surplus } },
        { $set: { status: 'REVOKED', revokedAt: new Date() } },
      );
    }
    return session;
  } catch (err) {
    await EncryptionSession.deleteOne({ _id: session._id }).catch(() => {});
    throw err;
  }
}

/** Any live session by id, anonymous or not. The caller checks who it belongs to. */
export const findLiveSessionById = (id: string) =>
  EncryptionSession.findOne({ _id: id, status: 'ACTIVE', expiresAt: { $gt: new Date() } });

/** A session that is this user's, active and not expired. Anything else is null (the caller must not say why). */
export const findLiveEncryptionSession = (id: string, userId: string) =>
  EncryptionSession.findOne({
    _id: id,
    userId,
    status: 'ACTIVE',
    expiresAt: { $gt: new Date() },
  });

export async function revokeEncryptionSession(id: string, userId: string): Promise<boolean> {
  const res = await EncryptionSession.updateOne(
    { _id: id, userId, status: 'ACTIVE' },
    { $set: { status: 'REVOKED', revokedAt: new Date() } },
  );
  return res.modifiedCount > 0;
}

/**
 * Atomically records a request id for a session. true = first time seen; false = replay.
 * Uses unique compound index on { sessionId, requestId } so parallel instances cannot both win.
 */
export async function claimRequestId(sessionId: string, requestId: string, keepSeconds: number): Promise<boolean> {
  try {
    await EncryptionRequestId.create({
      sessionId,
      requestId,
      expiresAt: new Date(Date.now() + keepSeconds * 1000),
    });
    return true;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) return false;
    throw err;
  }
}

/** Nightly: drops request ids past their window and sessions that ended more than a day ago. */
export async function purgeEncryption(now = new Date()) {
  await EncryptionRequestId.deleteMany({ expiresAt: { $lt: now } });
  const cutoff = new Date(now.getTime() - 86_400_000);
  const res = await EncryptionSession.deleteMany({
    $or: [{ expiresAt: { $lt: cutoff } }, { revokedAt: { $lt: cutoff } }],
  });
  return { deleted: res.deletedCount ?? 0 };
}
