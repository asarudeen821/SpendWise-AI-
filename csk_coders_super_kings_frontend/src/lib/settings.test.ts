import { describe, expect, it } from 'vitest';
import type { Department, Member } from '@/api/settings';
import {
  approvalPreview,
  financialYearLabel,
  isInviteExpired,
  memberAccess,
  resolveAuditFilter,
  resolveTab,
  splitEmails,
  tabsFor,
} from './settings';
import { departmentSchema, inviteSchema } from './validation/settings';

const member = (over: Partial<Member>): Member => ({
  id: 'm1',
  name: 'Priya Nair',
  email: 'priya@acme.example',
  role: 'FINANCE',
  status: 'ACTIVE',
  lastActiveAt: null,
  invitedAt: null,
  isYou: false,
  ...over,
});

describe('which tabs each role sees', () => {
  it('owners and admins see all seven, in board order', () => {
    const keys = tabsFor('ADMIN').map((t) => t.label);
    expect(keys).toEqual([
      'General',
      'Members',
      'Departments & cost centres',
      'Approval chain',
      'Notifications',
      'Audit log',
      'Danger zone',
    ]);
    expect(tabsFor('OWNER')).toHaveLength(7);
  });
  it('finance sees General and the audit log; the rest only General', () => {
    expect(tabsFor('FINANCE').map((t) => t.key)).toEqual(['general', 'audit']);
    for (const role of ['APP_OWNER', 'PROCUREMENT', 'VIEWER', 'PLATFORM_ADMIN'] as const) {
      expect(tabsFor(role).map((t) => t.key)).toEqual(['general']);
    }
  });
  it('?tab= falls back to General when unknown or not allowed', () => {
    expect(resolveTab('members', 'ADMIN')).toBe('members');
    expect(resolveTab('members', 'FINANCE')).toBe('general');
    expect(resolveTab('audit', 'FINANCE')).toBe('audit');
    expect(resolveTab('danger', 'VIEWER')).toBe('general');
    expect(resolveTab('nope', 'OWNER')).toBe('general');
    expect(resolveTab(null, 'OWNER')).toBe('general');
  });
});

describe('who may change a member', () => {
  const kavya = member({ id: 'k', name: 'Kavya', role: 'OWNER' });
  const me = member({ id: 'me', name: 'Dev', role: 'ADMIN', isYou: true });
  const priya = member({});
  const list = [kavya, me, priya];

  it('the last owner is locked, with the reason', () => {
    const access = memberAccess('OWNER', kavya, list);
    expect(access).toEqual({ kind: 'locked', reason: expect.stringMatching(/last owner/) });
  });
  it('with two owners, an owner may change the other one', () => {
    const second = member({ id: 'o2', role: 'OWNER' });
    expect(memberAccess('OWNER', kavya, [...list, second]).kind).toBe('edit');
  });
  it('admins cannot change owners, nor make anyone an owner', () => {
    const second = member({ id: 'o2', role: 'OWNER' });
    expect(memberAccess('ADMIN', second, [...list, second])).toEqual({
      kind: 'locked',
      reason: 'Only an owner can change another owner',
    });
    const access = memberAccess('ADMIN', priya, list);
    expect(access.kind === 'edit' && access.roles.includes('OWNER')).toBe(false);
    const asOwner = memberAccess('OWNER', priya, list);
    expect(asOwner.kind === 'edit' && asOwner.roles.includes('OWNER')).toBe(true);
  });
  it('nobody changes their own row here', () => {
    expect(memberAccess('ADMIN', me, list).kind).toBe('locked');
  });
  it('roles that cannot edit settings see no controls', () => {
    expect(memberAccess('FINANCE', priya, list).kind).toBe('locked');
  });
  it('an invited owner does not count as an owner', () => {
    const invitedOwner = member({ id: 'i', role: 'OWNER', status: 'INVITED' });
    expect(memberAccess('OWNER', kavya, [...list, invitedOwner]).kind).toBe('locked');
  });
});

describe('approval chain preview', () => {
  it('matches the board with procurement off', () => {
    expect(approvalPreview({ appOwner: true, finance: true, procurement: false })).toEqual([
      'Raised',
      'App owner',
      'Finance',
      'Applied',
    ]);
  });
  it('follows every switch, in order', () => {
    expect(approvalPreview({ appOwner: false, finance: true, procurement: true })).toEqual([
      'Raised',
      'Finance',
      'Procurement',
      'Applied',
    ]);
    expect(approvalPreview({ appOwner: false, finance: false, procurement: false })).toEqual([
      'Raised',
      'Applied',
    ]);
  });
});

describe('small rules', () => {
  it('financial year labels', () => {
    expect(financialYearLabel(4)).toBe('April to March');
    expect(financialYearLabel(1)).toBe('January to December');
    expect(financialYearLabel(12)).toBe('December to November');
  });
  it('audit filter from ?type=', () => {
    expect(resolveAuditFilter('sign-ins').type).toBe('SIGN_IN');
    expect(resolveAuditFilter('junk').key).toBe('all');
    expect(resolveAuditFilter(null).type).toBeNull();
  });
  it('invites expire after 7 days', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const sent = (iso: string) => member({ status: 'INVITED', name: null, invitedAt: iso });
    expect(isInviteExpired(sent('2026-12-03T12:00:01Z'), now)).toBe(false); // just under 7 days
    expect(isInviteExpired(sent('2026-12-03T11:59:00Z'), now)).toBe(true);
    expect(isInviteExpired(member({ invitedAt: '2026-01-01T00:00:00Z' }), now)).toBe(false); // joined
  });
  it('splits pasted emails', () => {
    expect(splitEmails(' A@x.com, b@x.com;\nc@x.com  a@x.com <d@x.com>')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
      'd@x.com',
    ]);
    expect(splitEmails('  ')).toEqual([]);
  });
});

describe('invite form', () => {
  const schema = inviteSchema([
    member({ email: 'priya@acme.example' }),
    member({ id: 'i', email: 'rohan@acme.example', status: 'INVITED', name: null }),
  ]);
  const problem = (emails: string) => {
    const r = schema.safeParse({ emails, role: 'FINANCE' });
    return r.success ? null : r.error.issues[0]?.message;
  };
  it('accepts new people', () => {
    expect(problem('new@acme.example, two@acme.example')).toBeNull();
  });
  it('explains each refusal', () => {
    expect(problem('')).toBe('Enter at least one email');
    expect(problem('not-an-email')).toBe('"not-an-email" isn\'t a valid email');
    expect(problem('PRIYA@acme.example')).toBe('priya@acme.example is already in this company');
    expect(problem('rohan@acme.example')).toMatch(/already invited/);
    expect(problem(Array.from({ length: 21 }, (_, i) => `p${i}@x.com`).join(','))).toMatch(
      /up to 20/,
    );
  });
  it('only roles the API accepts for invites', () => {
    expect(schema.safeParse({ emails: 'a@x.com', role: 'OWNER' }).success).toBe(false);
    expect(schema.safeParse({ emails: 'a@x.com', role: 'VIEWER' }).success).toBe(false);
  });
});

describe('department form', () => {
  const existing: Department[] = [
    {
      id: 'd1',
      name: 'Engineering',
      costCentre: 'CC-1001',
      headId: null,
      headName: null,
      people: 1,
      yearlySpendInr: 0,
    },
  ];
  it('upper-cases the cost centre and checks its shape', () => {
    const r = departmentSchema(existing, null).safeParse({
      name: 'Sales',
      costCentre: ' cc-2001 ',
      headId: '',
    });
    expect(r.success && r.data.costCentre).toBe('CC-2001');
    expect(
      departmentSchema(existing, null).safeParse({ name: 'Sales', costCentre: 'C', headId: '' })
        .success,
    ).toBe(false);
  });
  it('names and cost centres are unique, except for the one being edited', () => {
    const add = departmentSchema(existing, null).safeParse({
      name: 'engineering',
      costCentre: 'cc-1001',
      headId: '',
    });
    expect(add.success).toBe(false);
    expect(add.error?.issues.map((i) => i.path[0])).toEqual(['name', 'costCentre']);
    const edit = departmentSchema(existing, 'd1').safeParse({
      name: 'Engineering',
      costCentre: 'CC-1001',
      headId: '',
    });
    expect(edit.success).toBe(true);
  });
});
