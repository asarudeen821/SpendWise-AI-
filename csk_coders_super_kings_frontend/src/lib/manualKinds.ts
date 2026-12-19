import type { ManualKind, ManualValues } from '@/api/manual';
import type { Role } from '@/api/auth';
import { formatINR, formatLakhShort } from '@/lib/formatINR';

export type FieldType =
  'text' | 'email' | 'number' | 'date' | 'select' | 'catalogue' | 'person' | 'file';

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  options?: { value: string; label: string }[];
  /** Fill the choices from the company's own list (departments). */
  optionsFrom?: 'departments';
  /** Shown only while this is true, e.g. "Leaving date" once the status is Left. */
  showWhen?: (v: ManualValues) => boolean;
}

export interface SectionDef {
  title: string;
  blurb?: string;
  fields: FieldDef[];
}

const opts = (...labels: string[]) =>
  labels.map((l) => ({ value: l.toLowerCase().replace(/\s+/g, '-'), label: l }));
const yesNo = opts('Yes', 'No');
const CATEGORIES = [
  'Collaboration',
  'Design',
  'Engineering',
  'Sales',
  'Marketing',
  'Finance',
  'HR',
  'Security',
  'Other',
].map((c) => ({ value: c, label: c }));
const PLANS = ['Free', 'Starter', 'Business', 'Enterprise', 'Other'].map((c) => ({
  value: c,
  label: c,
}));
const BOUGHT = ['Corporate card', 'Purchase order', 'Direct invoice', 'Reseller', 'Other'].map(
  (c) => ({ value: c, label: c }),
);

export interface KindDef {
  kind: ManualKind;
  label: string;
  /** What is saved is called this in the toast. */
  nameField: string;
  sections: SectionDef[];
  defaults: ManualValues;
  /** Roles that may add this kind. */
  roles: readonly Role[];
}

export const KINDS: readonly KindDef[] = [
  {
    kind: 'subscription',
    label: 'Subscription',
    nameField: 'name',
    roles: ['OWNER', 'ADMIN', 'PROCUREMENT'],
    defaults: {
      name: '',
      vendor: '',
      plan: '',
      category: '',
      seats: '',
      price: '',
      cycle: 'monthly',
      currency: 'INR',
      startDate: '',
      renewalDate: '',
      autoRenews: 'yes',
      noticeDays: '',
      ownerEmail: '',
      department: '',
      boughtThrough: '',
      poNumber: '',
    },
    sections: [
      {
        title: 'The app',
        blurb: 'Start typing and pick from the catalogue so usage and prices match later.',
        fields: [
          { name: 'name', label: 'App name', type: 'catalogue', required: true },
          { name: 'vendor', label: 'Vendor', type: 'text', required: true },
          { name: 'plan', label: 'Plan / edition', type: 'select', options: PLANS },
          { name: 'category', label: 'Category', type: 'select', options: CATEGORIES },
        ],
      },
      {
        title: 'Seats and price',
        blurb: 'Price is required, otherwise savings for this app are skipped.',
        fields: [
          { name: 'seats', label: 'Seats bought', type: 'number', required: true },
          {
            name: 'price',
            label: 'Price per seat (₹)',
            type: 'number',
            required: true,
            hint: 'Before GST',
          },
          {
            name: 'cycle',
            label: 'Billing cycle',
            type: 'select',
            required: true,
            options: opts('Monthly', 'Yearly'),
          },
          {
            name: 'currency',
            label: 'Currency',
            type: 'select',
            options: ['INR', 'USD', 'GBP', 'SGD', 'AED'].map((c) => ({ value: c, label: c })),
          },
        ],
      },
      {
        title: 'Dates and renewal',
        blurb: 'Used for renewal reminders and the notice-period warning.',
        fields: [
          { name: 'startDate', label: 'Start date', type: 'date' },
          { name: 'renewalDate', label: 'Renewal date', type: 'date', required: true },
          {
            name: 'autoRenews',
            label: 'Auto-renews',
            type: 'select',
            options: yesNo.map((o) => ({ value: o.value, label: o.label })),
          },
          { name: 'noticeDays', label: 'Notice period (days)', type: 'number' },
        ],
      },
      {
        title: 'Who owns it',
        blurb: 'The app owner approves savings ideas for this app first.',
        fields: [
          { name: 'ownerEmail', label: 'App owner email', type: 'person' },
          { name: 'department', label: 'Department', type: 'select', optionsFrom: 'departments' },
          { name: 'boughtThrough', label: 'Bought through', type: 'select', options: BOUGHT },
          {
            name: 'poNumber',
            label: 'PO or invoice number',
            type: 'text',
            placeholder: 'Optional',
          },
        ],
      },
    ],
  },
  {
    kind: 'employee',
    label: 'Employee',
    nameField: 'fullName',
    roles: ['OWNER', 'ADMIN'],
    defaults: {
      fullName: '',
      workEmail: '',
      employeeId: '',
      department: '',
      status: 'active',
      leavingDate: '',
      managerEmail: '',
      type: '',
    },
    sections: [
      {
        title: 'The person',
        fields: [
          { name: 'fullName', label: 'Full name', type: 'text', required: true },
          { name: 'workEmail', label: 'Work email', type: 'email', required: true },
          { name: 'employeeId', label: 'Employee ID', type: 'text' },
          {
            name: 'type',
            label: 'Type',
            type: 'select',
            options: ['Full-time', 'Contract', 'Intern'].map((c) => ({ value: c, label: c })),
          },
        ],
      },
      {
        title: 'Team and status',
        fields: [
          { name: 'department', label: 'Department', type: 'select', optionsFrom: 'departments' },
          { name: 'managerEmail', label: 'Manager email', type: 'person' },
          {
            name: 'status',
            label: 'Status',
            type: 'select',
            required: true,
            options: [
              { value: 'active', label: 'Active' },
              { value: 'left', label: 'Left' },
              { value: 'on-leave', label: 'On leave' },
            ],
          },
          {
            name: 'leavingDate',
            label: 'Leaving date',
            type: 'date',
            required: true,
            showWhen: (v) => v.status === 'left',
          },
        ],
      },
    ],
  },
  {
    kind: 'usage',
    label: 'Usage',
    nameField: 'userEmail',
    roles: ['OWNER', 'ADMIN'],
    defaults: { app: '', userEmail: '', lastActive: '', daysActive: '', licenceType: '' },
    sections: [
      {
        title: 'Who used what',
        fields: [
          { name: 'app', label: 'App', type: 'catalogue', required: true },
          { name: 'userEmail', label: 'User email', type: 'person', required: true },
          { name: 'lastActive', label: 'Last active', type: 'date', required: true },
          { name: 'daysActive', label: 'Days active (last 30)', type: 'number' },
          { name: 'licenceType', label: 'Licence type', type: 'text' },
        ],
      },
    ],
  },
  {
    kind: 'invoice',
    label: 'Invoice',
    nameField: 'invoiceNumber',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    defaults: {
      invoiceNumber: '',
      vendor: '',
      invoiceDate: '',
      billingPeriod: '',
      amount: '',
      seatsBilled: '',
    },
    sections: [
      {
        title: 'The invoice',
        fields: [
          { name: 'invoiceNumber', label: 'Invoice number', type: 'text', required: true },
          { name: 'vendor', label: 'Vendor', type: 'text', required: true },
          { name: 'invoiceDate', label: 'Invoice date', type: 'date', required: true },
          {
            name: 'billingPeriod',
            label: 'Billing period',
            type: 'text',
            placeholder: 'e.g. Jan to Mar 2027',
          },
        ],
      },
      {
        title: 'Amount',
        fields: [
          { name: 'amount', label: 'Amount (₹)', type: 'number', required: true },
          { name: 'seatsBilled', label: 'Seats billed', type: 'number' },
          {
            name: 'file',
            label: 'Attach invoice',
            type: 'file',
            hint: 'PDF or image, up to 10 MB',
          },
        ],
      },
    ],
  },
  {
    kind: 'contract',
    label: 'Contract / PO',
    nameField: 'contractNumber',
    roles: ['OWNER', 'ADMIN', 'PROCUREMENT'],
    defaults: {
      contractNumber: '',
      vendor: '',
      startDate: '',
      endDate: '',
      totalValue: '',
      seats: '',
      autoRenews: 'no',
      noticeDays: '',
    },
    sections: [
      {
        title: 'The contract',
        fields: [
          { name: 'contractNumber', label: 'PO / contract number', type: 'text', required: true },
          { name: 'vendor', label: 'Vendor', type: 'text', required: true },
          { name: 'startDate', label: 'Contract start', type: 'date', required: true },
          { name: 'endDate', label: 'Contract end', type: 'date', required: true },
        ],
      },
      {
        title: 'Value and terms',
        fields: [
          { name: 'totalValue', label: 'Total value (₹)', type: 'number' },
          { name: 'seats', label: 'Seats', type: 'number' },
          {
            name: 'autoRenews',
            label: 'Auto-renews',
            type: 'select',
            options: yesNo.map((o) => ({ value: o.value, label: o.label })),
          },
          { name: 'noticeDays', label: 'Notice period (days)', type: 'number' },
        ],
      },
    ],
  },
];

export const kindDef = (kind: ManualKind): KindDef =>
  KINDS.find((k) => k.kind === kind) ?? (KINDS[0] as KindDef);
export const kindsFor = (role: Role): KindDef[] => KINDS.filter((k) => k.roles.includes(role));
export const canAddManually = (role: Role) => kindsFor(role).length > 0;

export const dateFieldsOf = (kind: ManualKind): string[] =>
  kindDef(kind).sections.flatMap((s) =>
    s.fields.filter((f) => f.type === 'date').map((f) => f.name),
  );

const num = (s: string | undefined) => {
  const n = Number((s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const money = (n: number, currency: string) =>
  currency === 'INR' || currency === ''
    ? formatINR(n)
    : `${currency} ${Math.round(n).toLocaleString('en-IN')}`;

export interface Summary {
  label: string;
  value: string;
  detail: string;
}

/** The card under the checks: what this entry costs or frees up. null until there is enough to say. */
export function summaryFor(
  kind: ManualKind,
  v: ManualValues,
  facts: { seatsHeld?: number } = {},
): Summary | null {
  if (kind === 'subscription') {
    const seats = num(v.seats);
    const price = num(v.price);
    if (seats < 1 || price <= 0) return null;
    const monthly = v.cycle !== 'yearly';
    const cur = v.currency ?? 'INR';
    const unit = cur === 'INR' || cur === '' ? '₹' : `${cur} `;
    return {
      label: 'Yearly cost',
      value:
        cur === 'INR' || cur === ''
          ? formatLakhShort(seats * price * (monthly ? 12 : 1))
          : money(seats * price * (monthly ? 12 : 1), cur),
      detail: `${seats} seats × ${unit}${price.toLocaleString('en-IN')} × ${monthly ? '12 months' : '1 year'}`,
    };
  }
  if (kind === 'employee') {
    if (v.status !== 'left') return null;
    const n = facts.seatsHeld ?? 0;
    return {
      label: 'Seats to free up',
      value: String(n),
      detail: n === 1 ? 'They hold 1 seat' : `They hold ${n} seats`,
    };
  }
  if (kind === 'invoice') {
    const amount = num(v.amount);
    return amount > 0
      ? {
          label: 'Invoice amount',
          value: formatINR(amount),
          detail: v.seatsBilled ? `${v.seatsBilled} seats billed` : 'Amount on the invoice',
        }
      : null;
  }
  if (kind === 'contract') {
    const total = num(v.totalValue);
    return total > 0
      ? {
          label: 'Contract value',
          value: formatINR(total),
          detail: v.seats ? `${v.seats} seats` : 'Total over the contract',
        }
      : null;
  }
  return null;
}
