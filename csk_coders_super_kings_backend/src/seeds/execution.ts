import 'dotenv/config';
import { withTenant } from '../lib/tenant';
import {
  Approval,
  connectDb,
  disconnectDb,
  ensureSequenceAtLeast,
  ExecutionEvidence,
  ExecutionTask,
  Merchant,
  User,
} from '../models';
import type { TaskMode, TaskStatus } from '../models/ExecutionTask';

/** A one-page PDF, so "View proof" has something to open in the demo. */
const demoProofPdf = (title: string) => {
  const text = `BT /F1 18 Tf 72 720 Td (${title.replace(/[()\\]/g, '')}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
};

interface Spec {
  number: number;
  approvalNumber: number;
  title: string;
  amount: number;
  status: TaskStatus;
  mode: TaskMode;
  connector?: string;
  detail: string;
  assignee?: 'meera' | 'priya';
  doneBy?: 'meera';
  doneToday?: boolean;
  errorCode?: string;
}

/**
 * The Execution design board: 7 approved changes worth ₹11.1 L, ₹5.7 L changed at the vendor,
 * ₹4.8 L verified with proof. Approved = every task, avoided = waiting to verify + verified, realised = verified.
 */
export const ACME_TASKS: Spec[] = [
  { number: 311, approvalNumber: 1019, title: 'Remove 64 leaver seats (October batch)', amount: 300_000, status: 'IN_PROGRESS', mode: 'MIXED', detail: 'Microsoft 365, Slack, Zoom by API · 3 apps by Dev V.' },
  { number: 308, approvalNumber: 1028, title: 'Give 6 idle Figma seats to Product', amount: 90_000, status: 'DONE', mode: 'MANUAL', detail: 'Meera S. in Figma admin', assignee: 'meera', doneBy: 'meera', doneToday: true },
  { number: 305, approvalNumber: 1024, title: 'Stop paying for 68 unassigned Zoom seats', amount: 110_000, status: 'FAILED', mode: 'API', connector: 'Zoom', detail: 'Zoom API', errorCode: '3412' },
  { number: 302, approvalNumber: 1033, title: 'Cut DocuSign to 35 seats at renewal', amount: 130_000, status: 'TODO', mode: 'MANUAL', detail: 'Priya N. with the DocuSign account manager', assignee: 'priya' },
  { number: 298, approvalNumber: 1012, title: 'Remove 41 unused Microsoft 365 E3 seats', amount: 240_000, status: 'VERIFIED', mode: 'API', connector: 'Microsoft 365', detail: 'Microsoft 365 API' },
  { number: 296, approvalNumber: 1009, title: 'Reassign 9 rarely used Salesforce seats', amount: 190_000, status: 'VERIFIED', mode: 'API', connector: 'Salesforce', detail: 'Salesforce API' },
  { number: 291, approvalNumber: 1010, title: 'Free 14 Jira seats from people who moved team', amount: 50_000, status: 'VERIFIED', mode: 'API', connector: 'Jira', detail: 'Jira API' },
];

const DAY = 24 * 3600 * 1000;

/**
 * Adds the demo execution tasks to a company that already exists, without touching anything else.
 * Safe to run again: a company that has tasks is left as it is.
 */
export async function seedExecution(merchantId: string, specs: Spec[] = ACME_TASKS) {
  const byEmail = async (email: string) => (await User.findOne({ email }))?.id ?? null;
  const people = { meera: await byEmail('meera@acme.example'), priya: await byEmail('priya@acme.example') };

  return withTenant(merchantId, async (db) => {
    if (await db.count(ExecutionTask, {})) return 0;
    let created = 0;
    const today = new Date();
    today.setHours(10, 40, 0, 0);
    for (const [i, s] of specs.entries()) {
      const approval = await db.create(Approval, {
        title: s.title, amount: s.amount, number: s.approvalNumber, status: 'APPROVED', currentStep: 'DONE', currentStepRole: null,
      });
      const verified = s.status === 'VERIFIED';
      const finished = verified || s.status === 'DONE';
      const doneAt = s.doneToday ? today : new Date(Date.now() - (10 + i) * DAY);
      const task = await db.create(ExecutionTask, {
        approvalId: approval.id,
        title: s.title,
        amount: s.amount,
        number: s.number,
        status: s.status,
        mode: s.mode,
        connector: s.connector ?? null,
        detail: s.detail,
        assigneeId: s.assignee ? people[s.assignee] : null,
        startedAt: s.status === 'TODO' ? null : new Date(Date.now() - (12 + i) * DAY),
        doneAt: finished ? doneAt : null,
        doneBy: s.doneBy ? people[s.doneBy] : null,
        errorCode: s.errorCode ?? null,
        attempts: s.status === 'FAILED' ? 1 : 0,
        verifiedAt: verified ? new Date(Date.now() - (6 + i) * DAY) : null,
        vendorCountOk: verified ? true : null,
        inventoryOk: verified ? true : null,
        realisedAmount: verified ? s.amount : null,
        createdAt: new Date(Date.now() - (14 + i) * DAY),
      });
      if (verified) {
        const data = demoProofPdf(`Credit note: ${s.title}`);
        await db.create(ExecutionEvidence, {
          taskId: task.id, kind: 'CREDIT_NOTE', fileName: `credit-note-${s.number}.pdf`, mimeType: 'application/pdf',
          sizeBytes: data.length, data, amount: s.amount,
        });
      }
      created++;
    }
    // Numbers of new approvals and tasks continue after the demo ones
    await ensureSequenceAtLeast('approval_number_seq', 1100);
    await ensureSequenceAtLeast('execution_number_seq', 1100);
    return created;
  });
}

async function main() {
  await connectDb();
  const merchant = await Merchant.findOne({ slug: 'acme' });
  if (!merchant) {
    console.log('No company "acme": run npm run db:seed first.');
    return;
  }
  console.log(`${merchant.name}: added ${await seedExecution(merchant.id)} execution tasks`);
}

if (require.main === module) {
  main()
    .catch((e) => { console.error('Seed failed:', e.message ?? e); process.exitCode = 1; })
    .finally(() => disconnectDb());
}
