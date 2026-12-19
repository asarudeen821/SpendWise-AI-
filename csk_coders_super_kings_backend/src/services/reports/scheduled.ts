import { writeAudit } from '../../lib/audit';
import { describeCron, nextRun } from '../../lib/cron';
import { AppError, conflict, notFound, unprocessable } from '../../lib/errors';
import { sendMail, type MailAttachment } from '../../lib/mailer';
import { logger } from '../../lib/logger';
import { formatInr } from '../../lib/money';
import { paginate } from '../../lib/pagination';
import { esc, renderPdf, reportHtml } from '../../lib/reportPdf';
import { EXCEL_MIME, workbook, type Sheet } from '../../lib/spreadsheet';
import type { TenantDb } from '../../lib/tenant';
import { Anomaly, App, Employee, Membership, Merchant, ScheduledReport, User, Vendor } from '../../models';
import type { ReportFormat, ReportWhat } from '../../models/ScheduledReport';
import { savingsStages } from '../savings.service';
import { dayMonthYear, pilotReport, pilotTable } from './pilot';
import { istDate } from './snapshots';

export const WHAT_LABEL: Record<ReportWhat, string> = {
  PILOT: 'Pilot results',
  SPEND_SUMMARY: 'Spend summary',
  RENEWALS: 'Renewals coming up',
  SAVINGS: 'Savings progress',
  ANOMALIES: 'Unusual spending and price changes',
  LICENCES: 'Unused licences',
};

const n = (v: unknown) => Number(v ?? 0);
const DAY_MS = 86_400_000;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface ReportContent {
  title: string;
  subtitle: string;
  sheets: Sheet[];
  /** One line under the table (totals). */
  note?: string;
}

/** The report's numbers, read fresh from the company's data. */
export async function buildContent(db: TenantDb, what: ReportWhat, now = new Date()): Promise<ReportContent> {
  const company = (await Merchant.findById(db.merchantId).select('name'))?.name ?? 'Your company';
  const subtitle = `${company} · ${dayMonthYear(istDate(now))}`;
  const title = WHAT_LABEL[what];

  switch (what) {
    case 'PILOT': {
      try {
        const r = await pilotReport(db, {}, now);
        const t = pilotTable(r);
        return { title: r.title, subtitle, sheets: [{ name: 'Pilot results', columns: t.columns, rows: t.rows }], note: t.summary };
      } catch (e) {
        if (e instanceof AppError && e.status === 422) {
          return { title, subtitle, sheets: [{ name: 'Pilot results', columns: ['Note'], rows: [[e.message]] }] };
        }
        throw e;
      }
    }
    case 'SPEND_SUMMARY': {
      const [apps, vendors] = await Promise.all([
        App.find(db.scope({ status: { $ne: 'RETIRED' } })).sort({ annualCost: -1 }),
        Vendor.find(db.scope({})).select('name'),
      ]);
      const vendorNames = new Map(vendors.map((v) => [v.id, v.name]));
      const total = apps.reduce((s, a) => s + n(a.annualCost), 0);
      return {
        title, subtitle,
        sheets: [{
          name: 'Spend', columns: ['App', 'Vendor', 'Yearly cost (INR)', 'Seats paid', 'Seats used'],
          rows: apps.slice(0, 200).map((a) => [a.name, a.vendorId ? (vendorNames.get(a.vendorId) ?? '') : '', n(a.annualCost), n(a.seatsPurchased), n(a.seatsUsed)]),
        }],
        note: `Yearly spend ${formatInr(total)} on ${apps.length} apps`,
      };
    }
    case 'RENEWALS': {
      const todayIso = now.toISOString().slice(0, 10);
      const plus90Iso = new Date(Date.parse(`${todayIso}T00:00:00Z`) + 90 * DAY_MS).toISOString().slice(0, 10);
      const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
      const apps = await App.find(db.scope({ status: { $ne: 'RETIRED' }, renewalDate: { $gte: todayIso, $lte: plus90Iso } })).sort({ renewalDate: 1 });
      const list = apps.map((a) => ({
        name: a.name,
        renews: a.renewalDate!,
        days: Math.round((Date.parse(`${a.renewalDate!}T00:00:00Z`) - todayMs) / DAY_MS),
        cost: n(a.annualCost),
      }));
      return {
        title, subtitle,
        sheets: [{
          name: 'Renewals', columns: ['App', 'Renews on', 'Days left', 'Yearly cost (INR)'],
          rows: list.map((r) => [r.name, r.renews, r.days, r.cost]),
        }],
        note: `${list.length} renewals in the next 90 days, worth ${formatInr(list.reduce((s, r) => s + r.cost, 0))} a year`,
      };
    }
    case 'SAVINGS': {
      const s = await savingsStages(db);
      return {
        title, subtitle,
        sheets: [{
          name: 'Savings', columns: ['Stage', 'Count', 'Amount (INR a year)'],
          rows: [
            ['Found', s.identified.count, s.identified.amount],
            ['Approved', s.approved.count, s.approved.amount],
            ['Changed at the vendor', s.avoided.count, s.avoided.amount],
            ['Realised (verified on invoices)', s.realised.count, s.realised.amount],
          ],
        }],
        note: `Found ${s.identified.amountFormatted} · Realised ${s.realised.amountFormatted}`,
      };
    }
    case 'ANOMALIES': {
      const list = await Anomaly.find(db.scope({ resolvedAt: null })).sort({ status: -1, detectedAt: -1 });
      return {
        title, subtitle,
        sheets: [{
          name: 'Findings', columns: ['App', 'Type', 'What we noticed', 'Change', 'Status'],
          rows: list.map((r) => [String(r.subject), String(r.type), String(r.noticed), String(r.change), String(r.status)]),
        }],
        note: `${list.filter((r) => r.status === 'OPEN').length} to check`,
      };
    }
    case 'LICENCES': {
      const apps = await App.find(db.scope({ status: { $ne: 'RETIRED' } }));
      const list = apps
        .filter((a) => a.seatsPurchased > a.seatsUsed)
        .map((a) => {
          const unused = Math.max(a.seatsPurchased - a.seatsUsed, 0);
          const cost = a.seatsPurchased > 0 ? (unused * a.annualCost) / a.seatsPurchased : 0;
          return { name: a.name, paid: a.seatsPurchased, used: a.seatsUsed, unused, cost };
        })
        .sort((x, y) => y.cost - x.cost);
      return {
        title, subtitle,
        sheets: [{
          name: 'Unused licences', columns: ['App', 'Seats paid', 'Seats used', 'Unused', 'Cost of unused (INR a year)'],
          rows: list.map((r) => [r.name, r.paid, r.used, r.unused, Math.round(r.cost)]),
        }],
        note: `${list.reduce((s, r) => s + r.unused, 0).toLocaleString('en-IN')} unused seats, costing ${formatInr(list.reduce((s, r) => s + r.cost, 0))} a year`,
      };
    }
  }
}

const show = (v: string | number | null) => (typeof v === 'number' ? v.toLocaleString('en-IN') : (v ?? ''));

function asText(c: ReportContent) {
  const lines = [c.subtitle, ''];
  for (const s of c.sheets) {
    lines.push(s.columns.join(' | '));
    for (const r of s.rows) lines.push(r.map(show).join(' | '));
    lines.push('');
  }
  if (c.note) lines.push(c.note);
  return lines;
}

function asHtml(c: ReportContent) {
  const tables = c.sheets
    .map((s) =>
      `<table><thead><tr>${s.columns.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>` +
      s.rows.map((r) => `<tr>${r.map((v) => `<td${typeof v === 'number' ? ' class="n"' : ''}>${esc(show(v))}</td>`).join('')}</tr>`).join('') +
      '</tbody></table>')
    .join('');
  return reportHtml(c.title, c.subtitle, tables + (c.note ? `<p class="summary">${esc(c.note)}</p>` : ''));
}

const fileBase = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';

/** Builds the report from the latest data and emails it to every recipient. */
export async function sendReport(db: TenantDb, r: ScheduledReport, now = new Date()) {
  const content = await buildContent(db, r.what, now);
  const attachments: MailAttachment[] = [];
  if (r.format === 'PDF') {
    const { pdf } = await renderPdf(asHtml(content), { title: content.title, lines: asText(content) });
    attachments.push({ filename: `${fileBase(r.name)}.pdf`, content: pdf, contentType: 'application/pdf' });
  } else if (r.format === 'EXCEL') {
    attachments.push({ filename: `${fileBase(r.name)}.xls`, content: workbook(content.sheets), contentType: EXCEL_MIME });
  }
  const text =
    r.format === 'EMAIL'
      ? asText(content).join('\n')
      : `${content.title}\n${content.subtitle}\n\n${content.note ?? ''}\n\nThe full report is attached.`;
  for (const to of r.recipients) {
    await sendMail({
      to,
      subject: `${r.name} · ${dayMonthYear(istDate(now))}`,
      text,
      html: r.format === 'EMAIL' ? asHtml(content) : undefined,
      attachments,
    });
  }
  await db.updateOne(ScheduledReport, { _id: r.id }, { $set: { lastRunAt: now } });
  r.lastRunAt = now;
  return content;
}

type ReportWithCreator = ScheduledReport & { creator?: { id: string; name: string } | null };

async function attachCreators(rows: ScheduledReport[]): Promise<ReportWithCreator[]> {
  const creatorIds = [...new Set(rows.map((r) => r.createdBy).filter((x): x is string => !!x))];
  const users = creatorIds.length ? await User.find({ _id: { $in: creatorIds } }).select('name') : [];
  const userById = new Map(users.map((u) => [u.id, { id: u.id, name: u.name }]));
  return rows.map((r) => {
    const out = r as ReportWithCreator;
    out.creator = r.createdBy ? (userById.get(r.createdBy) ?? null) : null;
    return out;
  });
}

export function toReportDto(r: ScheduledReport) {
  const creator = (r as ReportWithCreator).creator;
  return {
    id: r.id,
    name: r.name,
    what: r.what,
    whatLabel: WHAT_LABEL[r.what],
    cron: r.cron,
    schedule: describeCron(r.cron),
    recipients: r.recipients,
    format: r.format,
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    lastSentAt: r.lastRunAt?.toISOString() ?? null,
    nextRunAt: r.nextRunAt?.toISOString() ?? null,
    createdBy: creator ? { id: creator.id, name: creator.name } : null,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function listReports(db: TenantDb, q: { limit: number; cursor?: string }) {
  const { rows: found, nextCursor } = await paginate(ScheduledReport, { where: db.scope({}), limit: q.limit, cursor: q.cursor });
  const hydrated = await attachCreators(found);
  return { items: hydrated.map(toReportDto), nextCursor };
}

/** Recipients must be people of this company (members or employees): reports hold company data. */
async function checkRecipients(db: TenantDb, emails: string[]) {
  const members = await Membership.find({ merchantId: db.merchantId }).select('userId');
  const memberIds = members.map((m) => m.userId);
  const [users, employees] = await Promise.all([
    memberIds.length ? User.find({ _id: { $in: memberIds } }).select('email') : Promise.resolve([]),
    Employee.find(db.scope({})).select('email'),
  ]);
  const known = new Set([
    ...users.map((u) => u.email.toLowerCase()),
    ...employees.map((e) => e.email.toLowerCase()),
  ]);
  const outside = emails.filter((e) => !known.has(e));
  if (outside.length) {
    throw unprocessable(
      `Reports can only go to people in this company. Not found: ${outside.slice(0, 3).join(', ')}${outside.length > 3 ? ` and ${outside.length - 3} more` : ''}`,
      'RECIPIENT_OUTSIDE_COMPANY',
    );
  }
}

export interface NewReport {
  name: string;
  what: ReportWhat;
  cron: string;
  recipients: string[];
  format: ReportFormat;
}

export async function createReport(db: TenantDb, input: NewReport, userId: string, now = new Date()) {
  const recipients = [...new Set(input.recipients.map((e) => e.trim().toLowerCase()))];
  await checkRecipients(db, recipients);
  const trimmedName = input.name.trim();
  const taken = await db.findOne(ScheduledReport, { name: { $regex: `^${escapeRegex(trimmedName)}$`, $options: 'i' } });
  if (taken) throw conflict(`There is already a report called "${taken.name}"`);
  try {
    const r = await db.create(ScheduledReport, {
      name: trimmedName,
      what: input.what,
      cron: input.cron.trim().replace(/\s+/g, ' '),
      recipients,
      format: input.format,
      nextRunAt: nextRun(input.cron, now),
      createdBy: userId,
    });
    const [hydrated] = await attachCreators([r]);
    return toReportDto(hydrated);
  } catch (e: unknown) {
    if ((e as { code?: number })?.code === 11000) throw conflict(`There is already a report called "${trimmedName}"`);
    throw e;
  }
}

export async function runReportNow(db: TenantDb, id: string, now = new Date()) {
  const r = await db.findById(ScheduledReport, id);
  if (!r) throw notFound('Report not found');
  await sendReport(db, r, now);
  const people = r.recipients.length;
  const fresh = (await db.findById(ScheduledReport, id))!;
  const [hydrated] = await attachCreators([fresh]);
  return {
    report: toReportDto(hydrated),
    message: `${r.name} is on its way to ${people} ${people === 1 ? 'person' : 'people'}`,
    sentAt: now.toISOString(),
  };
}

/** The worker: every report whose time has come is sent, then booked for its next time. */
export async function runDueReports(db: TenantDb, now = new Date()) {
  const due = await ScheduledReport.find(db.scope({ nextRunAt: { $lte: now } }))
    .sort({ nextRunAt: 1 })
    .limit(20);
  let sent = 0;
  let failed = 0;
  for (const r of due) {
    try {
      await sendReport(db, r, now);
      sent++;
      await writeAudit(
        { merchantId: db.merchantId, actorId: null, requestId: null },
        'report.run',
        'ScheduledReport',
        r.id,
        `Sent "${r.name}" on schedule`,
        { scheduled: true, recipients: r.recipients.length, format: r.format },
      );
    } catch (err) {
      // Booked for its next time all the same, so one bad run is not retried every 5 minutes
      failed++;
      logger.error({ report: r.id, err: (err as Error).message }, 'scheduled report failed');
    }
    await db.updateOne(ScheduledReport, { _id: r.id }, { $set: { nextRunAt: nextRun(r.cron, now) } });
  }
  return { sent, failed };
}
