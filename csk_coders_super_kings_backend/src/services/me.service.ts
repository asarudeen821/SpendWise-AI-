import { forbidden } from '../lib/errors';
import { Approval, Membership, Merchant, User } from '../models';

/**
 * Approvals waiting on this user per company.
 */
async function pendingByMerchant(userId: string): Promise<Map<string, number>> {
  const [memberships, user] = await Promise.all([
    Membership.find({ userId }).lean(),
    User.findById(userId).select('name').lean(),
  ]);
  if (memberships.length === 0) return new Map();

  const roleByMerchant = new Map(memberships.map((m) => [m.merchantId, m.role]));
  const approvals = await Approval.find({
    merchantId: { $in: memberships.map((m) => m.merchantId) },
    status: 'IN_APPROVAL',
  })
    .select('merchantId currentStepRole currentStepName')
    .lean();

  const counts = new Map<string, number>();
  const userNameLower = user?.name?.toLowerCase();
  for (const a of approvals) {
    const role = roleByMerchant.get(a.merchantId);
    const matchesRole = role && a.currentStepRole === role;
    const matchesName = Boolean(a.currentStepName && userNameLower && a.currentStepName.toLowerCase() === userNameLower);
    if (matchesRole || matchesName) {
      counts.set(a.merchantId, (counts.get(a.merchantId) ?? 0) + 1);
    }
  }
  return counts;
}

/** The user's companies, most recently opened first, then by name. Paused ones come back as PAUSED. */
export async function listMemberships(userId: string) {
  const [rows, pending] = await Promise.all([
    Membership.find({ userId }).lean(),
    pendingByMerchant(userId),
  ]);
  if (rows.length === 0) return [];
  const merchants = await Merchant.find({ _id: { $in: rows.map((r) => r.merchantId) } }).lean();
  const byId = new Map(merchants.map((m) => [m._id, m]));

  const items = rows
    .map((m) => {
      const merchant = byId.get(m.merchantId);
      if (!merchant) return null;
      return {
        merchantId: m.merchantId,
        slug: merchant.slug,
        name: merchant.name,
        logoUrl: merchant.logoUrl,
        role: m.role,
        status: merchant.paused ? ('PAUSED' as const) : ('ACTIVE' as const),
        lastOpenedAt: m.lastOpenedAt ? new Date(m.lastOpenedAt).toISOString() : null,
        pendingForYou: pending.get(m.merchantId) ?? 0,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return items.sort(
    (a, b) =>
      (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') || a.name.localeCompare(b.name),
  );
}

/** Remember the company the user is working in. Must be one of their own (active) memberships. */
export async function setLastMerchant(userId: string, merchantId: string) {
  const membership = await Membership.findOne({ userId, merchantId });
  const merchant = membership ? await Merchant.findById(merchantId).lean() : null;
  if (!membership || !merchant) throw forbidden('You are not a member of that company');
  if (merchant.paused) {
    throw forbidden('That company is paused', 'COMPANY_PAUSED');
  }
  const lastOpenedAt = new Date();
  await Promise.all([
    Membership.updateOne({ _id: membership.id }, { $set: { lastOpenedAt } }),
    User.updateOne({ _id: userId }, { $set: { lastMerchantId: merchantId } }),
  ]);
  return { lastMerchantId: merchantId, lastOpenedAt: lastOpenedAt.toISOString() };
}
