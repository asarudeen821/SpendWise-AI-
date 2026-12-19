import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const PERSON_SOURCES = ['HR', 'SSO', 'IMPORT', 'MANUAL', 'INTEGRATION'] as const;
export type PersonSource = (typeof PERSON_SOURCES)[number];

export interface IEmployee {
  _id: string;
  merchantId: string;
  departmentId: string | null;
  name: string;
  email: string;
  mobile: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  leftAt: string | null;
  leftOn: string | null;
  managerId: string | null;
  aliases: string[];
  previousDepartmentId: string | null;
  teamChangedAt: Date | null;
  source: PersonSource;
  createdBy: string | null;
  employeeCode: string | null;
  managerEmail: string | null;
  employmentType: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Employee = HydratedDocument<IEmployee>;

const schema = createSchema<IEmployee>(
  {
    merchantId: { type: String, required: true },
    departmentId: { type: String, default: null },
    name: { type: String, required: true },
    email: { type: String, required: true, trim: true },
    mobile: { type: String, default: null },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], required: true, default: 'ACTIVE' },
    leftAt: { type: String, default: null },
    leftOn: { type: String, default: null },
    managerId: { type: String, default: null },
    aliases: { type: [String], required: true, default: [] },
    previousDepartmentId: { type: String, default: null },
    teamChangedAt: { type: Date, default: null },
    source: { type: String, enum: PERSON_SOURCES, required: true, default: 'HR' },
    createdBy: { type: String, default: null },
    employeeCode: { type: String, default: null },
    managerEmail: { type: String, default: null },
    employmentType: { type: String, default: null },
  },
  { collection: 'employees' },
);

schema.index({ merchantId: 1, email: 1 }, { unique: true });
schema.index({ merchantId: 1, name: 1 });
schema.index({ merchantId: 1, aliases: 1 });

export const Employee = getOrCreateModel<IEmployee>('Employee', schema);
