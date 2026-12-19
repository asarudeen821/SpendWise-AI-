import { hashPassword, sha256 } from '../lib/auth';
import { writeAudit } from '../lib/audit';
import { AppError, forbidden, notFound, unauthorized, unprocessable, validation } from '../lib/errors';
import { notify } from '../lib/notify';
import { withTenant } from '../lib/tenant';
import { Invite, Membership, Merchant, User } from '../models';
import type { AcceptInviteInput } from '../validators/onboarding';
import { type ClientCtx, finishSignIn, membershipsOf, publicUser } from './auth.service';

const nowStatus = (i: Invite) =>
  i.status === 'PENDING' && i.expiresAt.getTime() < Date.now() ? ('EXPIRED' as const) : i.status;

/** Public: what the invite page shows. Unknown tokens are a plain 404. */
export async function previewInvite(token: string) {
  const hash = sha256(token);
  const invite = await Invite.findOne({ tokenHash: hash }).select('+tokenHash');
  if (!invite) throw notFound('This invitation was not found');
  const [merchant, inviter, existing] = await Promise.all([
    Merchant.findById(invite.merchantId),
    invite.invitedBy ? User.findById(invite.invitedBy) : null,
    User.findOne({ email: invite.email }),
  ]);
  if (!merchant) throw notFound('This invitation was not found');
  return {
    companyName: merchant.name,
    logoUrl: merchant.logoUrl,
    inviterName: inviter?.name ?? 'A colleague',
    role: invite.role,
    email: invite.email,
    status: nowStatus(invite),
    hasAccount: !!existing,
  };
}

export interface Acceptor {
  id: string;
  email: string;
}

export async function acceptInvite(
  token: string,
  input: AcceptInviteInput,
  acceptor: Acceptor | undefined,
  ctx: ClientCtx,
  requestId: string | null,
) {
  const hash = sha256(token);
  const invite = await Invite.findOne({ tokenHash: hash }).select('+tokenHash');
  if (!invite) throw notFound('This invitation was not found');
  const status = nowStatus(invite);
  if (status === 'ACCEPTED') throw unprocessable('This invitation has already been used', 'INVITE_USED');
  if (status === 'EXPIRED' || status === 'REVOKED') throw unprocessable('This invitation has expired', 'INVITE_EXPIRED');

  const merchant = await Merchant.findById(invite.merchantId);
  if (!merchant) throw notFound('This invitation was not found');
  if (merchant.paused) throw unprocessable('This company is paused', 'COMPANY_PAUSED');

  const existing = await User.findOne({ email: invite.email });
  let newUserInput: { email: string; name: string; passwordHash: string } | null = null;
  if (acceptor) {
    if (acceptor.email.toLowerCase() !== invite.email) {
      throw forbidden(`This invite is for ${invite.email}. Sign out and use that account.`, 'INVITE_WRONG_ACCOUNT');
    }
    if (!existing) throw unauthorized();
  } else if (existing) {
    throw new AppError(401, 'SIGN_IN_REQUIRED', 'Sign in to accept this invitation');
  } else {
    const fields: Record<string, string> = {};
    if (!input.fullName) fields.fullName = 'Enter your full name';
    if (!input.password) fields.password = 'Choose a password';
    if (Object.keys(fields).length) throw validation(fields);
    if (input.password!.toLowerCase() === invite.email) throw validation({ password: 'Password must not be your email' });
    newUserInput = {
      email: invite.email,
      name: input.fullName!,
      passwordHash: await hashPassword(input.password!),
    };
  }

  // Claim the invite atomically before creating/updating membership
  const claimed = await Invite.findOneAndUpdate(
    { _id: invite.id, status: 'PENDING', expiresAt: { $gt: new Date() } },
    { $set: { status: 'ACCEPTED' } },
    { returnDocument: 'after' },
  );
  if (!claimed) throw unprocessable('This invitation has already been used', 'INVITE_USED');

  let user: User;
  let created = false;
  if (newUserInput) {
    try {
      user = await User.create(newUserInput);
      created = true;
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        user = (await User.findOne({ email: invite.email }))!;
      } else {
        throw err;
      }
    }
  } else {
    user = existing!;
  }

  let membership = await Membership.findOne({ userId: user.id, merchantId: merchant.id });
  const alreadyMember = !!membership;
  if (!membership) {
    membership = await Membership.create({ userId: user.id, merchantId: merchant.id, role: invite.role, lastOpenedAt: new Date() });
  } else {
    await Membership.updateOne({ _id: membership.id }, { $set: { lastOpenedAt: new Date() } });
  }
  await User.updateOne({ _id: user.id }, { $set: { lastMerchantId: merchant.id } });
  user.lastMerchantId = merchant.id;

  await writeAudit(
    { merchantId: merchant.id, actorId: user.id, requestId },
    'invite.accept',
    'Invite',
    invite.id,
    `${user.email} joined ${merchant.name} as ${membership.role}`,
    { role: membership.role, accountCreated: created, alreadyMember },
  );
  if (invite.invitedBy && invite.invitedBy !== user.id) {
    await withTenant(merchant.id, () =>
      notify(
        [invite.invitedBy!],
        'invite.accepted',
        `${user.name} joined ${merchant.name}`,
        `${user.email} accepted your invitation as ${membership!.role.toLowerCase().replace('_', ' ')}.`,
      ),
    );
  }

  const company = { id: merchant.id, slug: merchant.slug, name: merchant.name };
  if (created) {
    return { kind: 'signedIn' as const, company, role: membership.role, session: await finishSignIn(user, ctx, false, null) };
  }
  return {
    kind: 'existing' as const,
    company,
    role: membership.role,
    user: publicUser(user),
    memberships: await membershipsOf(user.id),
  };
}
