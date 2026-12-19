import { conflict, forbidden, unprocessable } from '../../lib/errors';
import { formatInr, moneyOut } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import { Recommendation } from '../../models';
import { createApprovals, type Outcome, type Who } from '../approvals.service';
import { takeBackApprovals } from '../approvals.undo';
import { getPerson, type PersonApp } from './people.service';

export const PERSON_SEAT_RULE = 10;

export const personFingerprint = (personId: string, appId: string) => `p:${personId}:${appId}`;

function ideaFor(person: { name: string; status: 'ACTIVE' | 'LEFT'; leftOn: string | null }, a: PersonApp) {
  const reassign = a.waiting > 0 || a.action === 'REASSIGN';
  const evidence: string[] = [];
  if (person.status === 'LEFT') evidence.push(person.leftOn ? `${person.name} left on ${person.leftOn}.` : `${person.name} has left the company.`);
  evidence.push(a.lastUsedDays === null ? `The seat has never been used.` : `Last used ${a.lastUsedDays === 0 ? 'today' : `${a.lastUsedDays} days ago`}.`);
  if (a.waiting > 0) evidence.push(`${a.waiting} ${a.waiting === 1 ? 'person is' : 'people are'} waiting for a ${a.app} seat.`);
  return {
    action: reassign ? ('REASSIGN' as const) : ('CANCEL' as const),
    title: reassign
      ? a.waiting > 0 ? `Give ${person.name}'s ${a.app} seat to someone waiting` : `Reassign ${person.name}'s ${a.app} seat`
      : `Remove ${person.name}'s ${a.app} seat`,
    reason:
      person.status === 'LEFT'
        ? `${person.name} has left but still holds a ${a.app} seat (${formatInr(a.cost.value)} a year).`
        : a.usage === 'IN_USE'
          ? `Nobody in ${person.name}'s new team uses ${a.app}.`
          : `${person.name} ${a.usage === 'NOT_USED' ? "hasn't used" : 'rarely uses'} ${a.app} (${formatInr(a.cost.value)} a year).`,
    evidence,
  };
}

export interface FromPersonResult {
  ideas: { id: string; subscriptionId: string; action: 'REASSIGN' | 'CANCEL'; yearlySaving: number }[];
  outcomes: Outcome[];
  skipped: { subscriptionId: string; reason: string }[];
  total: { value: number; formatted: string };
  personName: string;
}

export async function ideasFromPerson(db: TenantDb, who: Who, personId: string, subscriptionIds: string[]): Promise<FromPersonResult> {
  const detail = await getPerson(db, personId);
  const byApp = new Map(detail.apps.map((a) => [a.subscriptionId, a]));

  const missing = subscriptionIds.filter((id) => !byApp.has(id));
  if (missing.length) {
    throw unprocessable(`${detail.person.name} has no seat of ${missing.length === 1 ? 'that app' : 'some of those apps'}`, 'NOT_THEIR_SEAT');
  }
  const chosen = subscriptionIds.map((id) => byApp.get(id)!);
  if (who.role === 'APP_OWNER' && chosen.some((a) => a.ownerUserId !== who.id)) {
    throw forbidden('You can only send seats of apps you own');
  }

  const toSend: string[] = [];
  const ideas: FromPersonResult['ideas'] = [];
  const skipped: FromPersonResult['skipped'] = [];
  for (const a of chosen) {
    const fingerprint = personFingerprint(personId, a.subscriptionId);
    const text = ideaFor(detail.person, a);
    const existing = await db.findOne(Recommendation, { fingerprint });
    if (existing && ['IN_APPROVAL', 'APPROVED', 'DONE'].includes(existing.status)) {
      skipped.push({ subscriptionId: a.subscriptionId, reason: 'Already sent for approval' });
      continue;
    }
    let rec: Recommendation;
    if (existing) {
      existing.status = 'OPEN';
      existing.action = text.action;
      existing.title = text.title;
      existing.reason = text.reason;
      existing.evidence = text.evidence;
      existing.yearlySaving = a.cost.value;
      existing.ownerUserId = a.ownerUserId;
      existing.dismissedUntil = null;
      existing.dismissedReason = null;
      await existing.save();
      rec = existing;
    } else {
      rec = await db.create(Recommendation, {
        appId: a.subscriptionId,
        appLabel: a.app,
        rule: PERSON_SEAT_RULE,
        action: text.action,
        title: text.title,
        reason: text.reason,
        evidence: text.evidence,
        confidence: a.usage === 'NOT_USED' || detail.person.status === 'LEFT' ? 'HIGH' : 'MEDIUM',
        yearlySaving: a.cost.value,
        ownerUserId: a.ownerUserId,
        basis: a.lastUsedDays,
        fingerprint,
      });
    }
    toSend.push(rec.id);
    ideas.push({ id: rec.id, subscriptionId: a.subscriptionId, action: text.action, yearlySaving: a.cost.value });
  }
  if (toSend.length === 0) throw conflict('These seats have already been sent for approval');

  const outcomes = await createApprovals(db, who, toSend);
  const total = ideas.reduce((n, i) => n + i.yearlySaving, 0);
  return { ideas, outcomes, skipped, total: moneyOut(total), personName: detail.person.name };
}

export async function undoFromPerson(db: TenantDb, who: Who, personId: string, approvalIds: string[]) {
  return takeBackApprovals(db, who, approvalIds, (rec) => rec.fingerprint.startsWith(`p:${personId}:`), 'That approval is not from this person');
}
