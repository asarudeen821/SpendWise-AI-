import { unprocessable, validation } from '../../lib/errors';
import { formatInr, moneyOut } from '../../lib/money';
import { esc, renderPdf, reportHtml } from '../../lib/reportPdf';
import type { TenantDb } from '../../lib/tenant';
import { App, Department } from '../../models';
import { savingsStages } from '../savings.service';
import { istDate, measure, pick, snapshotOn, type Values } from './snapshots';

export const PILOT_METRICS = ['yearlySpend', 'seatsInUse', 'unusedSeats', 'renewalsInTime', 'newSeatsBought'] as const;
export type PilotMetricKey = (typeof PILOT_METRICS)[number];

type Kind = 'money' | 'percent' | 'count';
const METRICS: { key: PilotMetricKey; label: string; kind: Kind; lowerIsBetter: boolean; value: (v: Values) => number }[] = [
  { key: 'yearlySpend', label: 'Yearly spend', kind: 'money', lowerIsBetter: true, value: (v) => v.SPEND },
  {
    key: 'seatsInUse', label: 'Seats in use', kind: 'percent', lowerIsBetter: false,
    value: (v) => (v.SEATS > 0 ? Math.round((v.SEATS_ACTIVE / v.SEATS) * 1000) / 10 : 0),
  },
  { key: 'unusedSeats', label: 'Unused seats', kind: 'count', lowerIsBetter: true, value: (v) => v.SEATS_UNUSED },
  {
    key: 'renewalsInTime', label: 'Renewals decided in time', kind: 'percent', lowerIsBetter: false,
    // Nothing due counts as all in time
    value: (v) => (v.RENEWALS_DUE > 0 ? Math.round((v.RENEWALS_ON_TIME / v.RENEWALS_DUE) * 1000) / 10 : 100),
  },
  { key: 'newSeatsBought', label: 'New seats bought', kind: 'count', lowerIsBetter: true, value: (v) => v.SEATS_NEW },
];

const fmt = (kind: Kind, n: number) =>
  kind === 'money' ? formatInr(n) : kind === 'percent' ? `${Number(n.toFixed(1))}%` : Math.round(n).toLocaleString('en-IN');

/** "-12%" for money and counts; "+9 pts" for percentages. */
function change(kind: Kind, before: number, after: number) {
  const diff = after - before;
  if (kind === 'percent') return `${diff > 0 ? '+' : diff < 0 ? '-' : ''}${Number(Math.abs(diff).toFixed(1))} pts`;
  if (before === 0) return diff === 0 ? 'No change' : `${diff > 0 ? '+' : '-'}${fmt(kind, Math.abs(diff))}`;
  const pct = Math.round((diff / before) * 100);
  return pct === 0 ? 'No change' : `${pct > 0 ? '+' : ''}${pct}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayMonthYear = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

/** "Design", "Design and IT", "Design, Sales and IT" */
const joinNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export interface PilotQuery {
  teams?: string[];
  before?: string;
  after?: string;
}

/** Team names (or ids) -> departments, matched without case. Unknown names are a validation error. */
async function resolveTeams(db: TenantDb, teams: string[]) {
  if (teams.length === 0) return [];
  const all = await Department.find(db.scope({})).sort({ name: 1 }).select('name');
  const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  const found: { id: string; name: string }[] = [];
  const missing: string[] = [];
  for (const t of teams) {
    const hit = all.find((d) => d.id === t || norm(d.name) === norm(t));
    if (!hit) missing.push(t);
    else if (!found.some((f) => f.id === hit.id)) found.push({ id: hit.id, name: hit.name });
  }
  if (missing.length) {
    throw validation(
      { teams: `No team called ${missing.map((m) => `"${m}"`).join(', ')}. Teams: ${all.map((d) => d.name).join(', ') || 'none yet'}` },
    );
  }
  return found;
}

/**
 * Before / after for the pilot teams: "before" always comes from the saved nightly numbers (real history);
 * "after" too when it is in the past, or the live numbers when it is today or later.
 * Defaults: the whole company, 90 days ago against today.
 */
export async function pilotReport(db: TenantDb, query: PilotQuery, now = new Date()) {
  const today = istDate(now);
  const after = query.after && query.after < today ? query.after : today;
  const before = query.before ?? istDate(new Date(now.getTime() - 90 * 86_400_000));
  if (before >= after) throw validation({ before: 'The "before" date must be earlier than the "after" date' });

  const teams = await resolveTeams(db, query.teams ?? []);
  const ids = teams.map((t) => t.id);

  const then = await snapshotOn(db, before, ids);
  if (!then) {
    throw unprocessable(
      `No numbers were saved in the month up to ${dayMonthYear(before)}${teams.length ? ' for these teams' : ''}, so there is nothing to compare with. They are saved every night from the day reports are turned on.`,
      'NO_HISTORY',
    );
  }
  const live = after === today;
  const later = live ? { date: today, values: pick(await measure(db, now), ids) } : await snapshotOn(db, after, ids);
  if (!later) throw unprocessable(`No numbers were saved in the month up to ${dayMonthYear(after)}`, 'NO_HISTORY');

  const [stages, spendAgg] = await Promise.all([
    savingsStages(db),
    App.aggregate<{ spend: number }>([
      { $match: { merchantId: db.merchantId, status: { $ne: 'RETIRED' } } },
      { $group: { _id: null, spend: { $sum: '$annualCost' } } },
    ]),
  ]);

  const metrics = METRICS.map((m) => {
    const b = m.value(then.values);
    const a = m.value(later.values);
    return {
      key: m.key,
      label: m.label,
      kind: m.kind,
      before: b,
      after: a,
      beforeFormatted: fmt(m.kind, b),
      afterFormatted: fmt(m.kind, a),
      changeFormatted: change(m.kind, b, a),
      lowerIsBetter: m.lowerIsBetter,
      improved: b === a ? null : m.lowerIsBetter ? a < b : a > b,
    };
  });

  const names = teams.map((t) => t.name);
  const realised = stages.realised.amount;
  return {
    title: names.length ? `Pilot results: ${joinNames(names)}` : 'Pilot results: whole company',
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    beforeDate: then.date,
    afterDate: later.date,
    requested: { before, after },
    live,
    metrics,
    summary: {
      spend: moneyOut(spendAgg[0]?.spend ?? 0),
      found: moneyOut(stages.identified.amount),
      applied: moneyOut(stages.avoided.amount),
      realised: moneyOut(realised),
      // The names the web app reads
      savingsFound: moneyOut(stages.identified.amount),
    },
  };
}

export type PilotReport = Awaited<ReturnType<typeof pilotReport>>;

/** The same report as a table, for PDF / Excel / email. */
export function pilotTable(r: PilotReport) {
  const b = `Before (${dayMonthYear(r.beforeDate)})`;
  const a = `After (${dayMonthYear(r.afterDate)})`;
  return {
    columns: ['Measure', b, a, 'Change'],
    rows: r.metrics.map((m) => [m.label, m.beforeFormatted, m.afterFormatted, m.changeFormatted]),
    summary: `Yearly spend ${r.summary.spend.formatted} · Savings found ${r.summary.found.formatted} · Applied ${r.summary.applied.formatted} · Realised (verified on invoices) ${r.summary.realised.formatted}`,
  };
}

export async function pilotPdf(r: PilotReport) {
  const t = pilotTable(r);
  const sub = `${dayMonthYear(r.beforeDate)} against ${dayMonthYear(r.afterDate)}`;
  const body =
    `<table><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
    r.metrics
      .map(
        (m) =>
          `<tr><td>${esc(m.label)}</td><td class="n">${esc(m.beforeFormatted)}</td><td class="n">${esc(m.afterFormatted)}</td>` +
          `<td class="n ${m.improved === null ? '' : m.improved ? 'good' : 'bad'}">${esc(m.changeFormatted)}</td></tr>`,
      )
      .join('') +
    `</tbody></table><p class="summary">${esc(t.summary)}</p>`;
  return renderPdf(reportHtml(r.title, sub, body), {
    title: r.title,
    lines: [sub, '', ...t.rows.map((row) => `${row[0]}: ${row[1]} -> ${row[2]} (${row[3]})`), '', ...t.summary.split(' · ')],
  });
}
