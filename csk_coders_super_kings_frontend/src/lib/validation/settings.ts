import { z } from 'zod';
import type { Department, Member } from '@/api/settings';
import { INVITE_ROLE_VALUES } from '@/lib/onboardingOptions';
import { splitEmails } from '@/lib/settings';
import { companyStepSchema } from './onboarding';

// ---- General ----------------------------------------------------------------------------------

/** Same rules as setup step 1 (and the server); the brand colour isn't on this tab. */
export const generalSchema = companyStepSchema.omit({ brandColour: true });
export type GeneralInput = z.input<typeof generalSchema>;
export type GeneralValues = z.output<typeof generalSchema>;

// ---- Invite people ----------------------------------------------------------------------------

export const MAX_INVITES = 20;
const EMAIL = z.email();

/** Emails go in one box (comma, space or new line between them), all with one role. */
export function inviteSchema(members: readonly Member[]) {
  const taken = new Map(members.map((m) => [m.email.toLowerCase(), m.status]));
  return z
    .object({ emails: z.string(), role: z.enum(INVITE_ROLE_VALUES, 'Choose a role') })
    .superRefine(({ emails }, ctx) => {
      const list = splitEmails(emails);
      const problem = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['emails'], message });
      if (list.length === 0) return problem('Enter at least one email');
      if (list.length > MAX_INVITES) return problem(`Invite up to ${MAX_INVITES} people at a time`);
      const bad = list.find((e) => !EMAIL.safeParse(e).success);
      if (bad) return problem(`"${bad}" isn't a valid email`);
      const already = list.find((e) => taken.has(e));
      if (already) {
        return problem(
          taken.get(already) === 'INVITED'
            ? `${already} is already invited. Use Resend invite instead.`
            : `${already} is already in this company`,
        );
      }
    });
}
export type InviteValues = z.infer<ReturnType<typeof inviteSchema>>;

// ---- Departments ------------------------------------------------------------------------------

export const COST_CENTRE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,19}$/;

/** Names and cost centres are unique within the company (case doesn't matter). */
export function departmentSchema(departments: readonly Department[], editingId: string | null) {
  const others = departments.filter((d) => d.id !== editingId);
  return z.object({
    name: z
      .string()
      .trim()
      .min(2, 'Enter a department name')
      .max(60, 'Use 60 characters or fewer')
      .refine((v) => !others.some((d) => d.name.toLowerCase() === v.toLowerCase()), {
        message: 'There is already a department with this name',
      }),
    costCentre: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, 'Enter a cost centre code')
      .regex(COST_CENTRE_PATTERN, 'Use 2 to 20 letters, numbers or dashes, e.g. CC-1001')
      .refine((v) => !others.some((d) => d.costCentre.toUpperCase() === v), {
        message: 'Another department already uses this cost centre',
      }),
    /** '' means nobody yet. */
    headId: z.string(),
  });
}
export type DepartmentFormInput = z.input<ReturnType<typeof departmentSchema>>;
export type DepartmentFormValues = z.output<ReturnType<typeof departmentSchema>>;
