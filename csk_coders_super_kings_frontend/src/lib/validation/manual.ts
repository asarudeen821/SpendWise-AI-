import { z } from 'zod';
import type { ManualKind } from '@/api/manual';
import { readDayInput } from '@/lib/dateInput';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (message: string) => z.string().trim().min(1, message);
const opt = z.string().trim();
const email = (message: string) =>
  z
    .string()
    .trim()
    .min(1, message)
    .refine((v) => v === '' || EMAIL.test(v), 'Write a full email, like name@company.com');
const optEmail = z
  .string()
  .trim()
  .refine((v) => v === '' || EMAIL.test(v), 'Write a full email, like name@company.com');

const day = (message: string) =>
  z
    .string()
    .trim()
    .min(1, message)
    .superRefine((v, ctx) => {
      if (v === '') return;
      const r = readDayInput(v);
      if ('problem' in r) ctx.addIssue({ code: 'custom', message: r.problem });
    });
const optDay = z
  .string()
  .trim()
  .superRefine((v, ctx) => {
    if (v === '') return;
    const r = readDayInput(v);
    if ('problem' in r) ctx.addIssue({ code: 'custom', message: r.problem });
  });

const number = (
  message: string,
  { min = 0, whole = false }: { min?: number; whole?: boolean } = {},
) =>
  z
    .string()
    .trim()
    .min(1, message)
    .refine(
      (v) => {
        if (v === '') return true;
        const n = Number(v.replace(/,/g, ''));
        return Number.isFinite(n) && n >= min && (!whole || Number.isInteger(n));
      },
      whole ? `${message.replace(/^Enter /, 'Enter a whole number for ')}` : message,
    );
const optNumber = (message: string, max = Infinity, whole = false) =>
  z
    .string()
    .trim()
    .refine((v) => {
      if (v === '') return true;
      const n = Number(v.replace(/,/g, ''));
      return Number.isFinite(n) && n >= 0 && n <= max && (!whole || Number.isInteger(n));
    }, message);

const isoOf = (v: string): string | null => {
  const r = v.trim() === '' ? null : readDayInput(v);
  return r && 'iso' in r ? r.iso : null;
};

const subscription = z
  .object({
    name: text('Enter the app name'),
    vendor: text('Enter the vendor'),
    plan: opt,
    category: opt,
    seats: number('Enter how many seats you buy', { min: 1, whole: true }),
    price: number('Enter the price per seat, before GST', { min: 0.01 }),
    cycle: z.enum(['monthly', 'yearly'], { error: 'Choose how often you are billed' }),
    currency: z.string().min(1),
    startDate: optDay,
    renewalDate: day('Enter the renewal date'),
    autoRenews: z.enum(['yes', 'no']),
    noticeDays: optNumber('Enter the notice period in days, 0 to 365', 365, true),
    ownerEmail: optEmail,
    department: opt,
    boughtThrough: opt,
    poNumber: opt,
  })
  .superRefine((v, ctx) => {
    const start = isoOf(v.startDate);
    const end = isoOf(v.renewalDate);
    if (start && end && end <= start)
      ctx.addIssue({
        code: 'custom',
        path: ['renewalDate'],
        message: 'The renewal date must come after the start date.',
      });
  });

const employee = z
  .object({
    fullName: text('Enter their full name'),
    workEmail: email('Enter their work email'),
    employeeId: opt,
    department: opt,
    status: z.enum(['active', 'left', 'on-leave'], { error: 'Choose a status' }),
    leavingDate: optDay,
    managerEmail: optEmail,
    type: opt,
  })
  .superRefine((v, ctx) => {
    if (v.status === 'left' && v.leavingDate.trim() === '')
      ctx.addIssue({ code: 'custom', path: ['leavingDate'], message: 'Enter the day they left.' });
  });

const usage = z.object({
  app: text('Enter the app'),
  userEmail: email('Enter the user’s email'),
  lastActive: day('Enter the day they were last active'),
  daysActive: optNumber('Enter a number of days from 0 to 30', 30, true),
  licenceType: opt,
});

const invoice = z.object({
  invoiceNumber: text('Enter the invoice number'),
  vendor: text('Enter the vendor'),
  invoiceDate: day('Enter the invoice date'),
  billingPeriod: opt,
  amount: number('Enter the invoice amount', { min: 0.01 }),
  seatsBilled: optNumber('Enter a whole number of seats', Infinity, true),
});

const contract = z
  .object({
    contractNumber: text('Enter the PO or contract number'),
    vendor: text('Enter the vendor'),
    startDate: day('Enter the contract start date'),
    endDate: day('Enter the contract end date'),
    totalValue: optNumber('Enter the total value in rupees'),
    seats: optNumber('Enter a whole number of seats', Infinity, true),
    autoRenews: z.enum(['yes', 'no']),
    noticeDays: optNumber('Enter the notice period in days, 0 to 365', 365, true),
  })
  .superRefine((v, ctx) => {
    const start = isoOf(v.startDate);
    const end = isoOf(v.endDate);
    if (start && end && end <= start)
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The end date must come after the start date.',
      });
  });

export const MANUAL_SCHEMAS = {
  subscription,
  employee,
  usage,
  invoice,
  contract,
} as const satisfies Record<ManualKind, z.ZodType>;

/** Dates become ISO once they are real; a date that is not real stays as typed, so the server can say so. */
export const withIsoDates = (
  values: Record<string, string>,
  dateFields: string[],
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, dateFields.includes(k) ? (isoOf(v) ?? v) : v]),
  );
