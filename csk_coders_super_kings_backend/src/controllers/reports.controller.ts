import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import * as alerts from '../services/reports/alerts';
import * as anomalies from '../services/reports/anomalies';
import { pilotPdf, pilotReport } from '../services/reports/pilot';
import * as scheduled from '../services/reports/scheduled';

/* ---------- Pilot results ---------- */

export const pilot = async (req: Request, res: Response) => {
  res.json(await pilotReport(req.db, req.valid.query));
};

export const pilotDownload = async (req: Request, res: Response) => {
  const report = await pilotReport(req.db, req.valid.query);
  const { pdf, engine } = await pilotPdf(report);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="spendwise-pilot-results.pdf"');
  res.setHeader('X-Pdf-Engine', engine);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
};

/* ---------- Unusual spending and price changes ---------- */

export const listAnomalies = async (req: Request, res: Response) => {
  res.json(await anomalies.listAnomalies(req.db, req.valid.query));
};

export const patchAnomaly = async (req: Request, res: Response) => {
  const { checked } = req.valid.body;
  const out = await anomalies.setChecked(req.db, req.valid.params.id, checked, req.user.id);
  if (out.changed) {
    await audit(req, checked ? 'anomaly.check' : 'anomaly.reopen', 'Anomaly', out.anomaly.id,
      `${req.user.email} ${checked ? 'marked as checked' : 'reopened'}: ${out.anomaly.app.name} (${out.anomaly.type}, ${out.anomaly.change})`,
      { from: out.before, to: out.anomaly.status });
  }
  res.json(out.anomaly);
};

/* ---------- Alerts ---------- */

export const listAlerts = async (req: Request, res: Response) => {
  res.json(await alerts.listAlerts(req.db, req.user.id));
};

export const patchAlert = async (req: Request, res: Response) => {
  const { key, on, recipientsRoles } = req.valid.body;
  const { before, rule } = await alerts.updateAlert(req.db, key, { on, recipientsRoles });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (before.on !== rule.on) changes.on = { from: before.on, to: rule.on };
  if (before.recipientsRoles.join() !== rule.recipientsRoles.join()) changes.recipientsRoles = { from: before.recipientsRoles, to: rule.recipientsRoles };
  if (Object.keys(changes).length) {
    await audit(req, 'alert.update', 'AlertRule', null,
      `${req.user.email} changed the alert "${rule.name}"${changes.on ? `: ${rule.on ? 'on' : 'off'}` : ''}`, { key, changes });
  }
  res.json(rule);
};

export const getPreference = async (req: Request, res: Response) => {
  res.json(await alerts.preferenceOf(req.db, req.user.id));
};

export const putPreference = async (req: Request, res: Response) => {
  const { before, preference } = await alerts.setPreference(req.db, req.user.id, req.valid.body.delivery);
  if (before.delivery !== preference.delivery || before.source !== preference.source) {
    await audit(req, 'alert.preference', 'NotificationPreference', null,
      `${req.user.email} now gets alerts ${preference.delivery === 'INSTANT' ? 'instantly' : 'in a daily digest'}`,
      { from: before.delivery, to: preference.delivery });
  }
  res.json(preference);
};

/* ---------- Reports sent automatically ---------- */

export const listReports = async (req: Request, res: Response) => {
  res.json(await scheduled.listReports(req.db, req.valid.query));
};

export const createReport = async (req: Request, res: Response) => {
  const report = await scheduled.createReport(req.db, req.valid.body, req.user.id);
  await audit(req, 'report.create', 'ScheduledReport', report.id,
    `${req.user.email} set up the report "${report.name}" (${report.schedule}, ${report.format})`,
    { what: report.what, cron: report.cron, format: report.format, recipients: report.recipients.length });
  res.status(201).json(report);
};

export const runReport = async (req: Request, res: Response) => {
  const out = await scheduled.runReportNow(req.db, req.valid.params.id);
  await audit(req, 'report.run', 'ScheduledReport', out.report.id, `${req.user.email} sent "${out.report.name}" now`,
    { recipients: out.report.recipients.length, format: out.report.format });
  res.json(out);
};
