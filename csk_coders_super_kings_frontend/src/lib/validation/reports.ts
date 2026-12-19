import { z } from 'zod';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "a@x.com, b@x.com" → ["a@x.com", "b@x.com"] (trimmed, blanks and repeats dropped). */
export const splitEmails = (text: string) => [
  ...new Set(
    text
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  ),
];

/** New report: a name, what, how often, who gets it, and in which format (the same limits as the server). */
export const newReportSchema = z.object({
  name: z.string().trim().min(1, 'Give the report a name').max(120, 'Use 120 characters or fewer'),
  what: z.enum(['PILOT', 'SPEND_SUMMARY', 'RENEWALS', 'SAVINGS', 'ANOMALIES', 'LICENCES'], {
    message: 'Choose what the report shows',
  }),
  frequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY'], {
    message: 'Choose how often it is sent',
  }),
  recipients: z
    .string()
    .trim()
    .min(1, 'Add at least one email address')
    .refine(
      (v) => splitEmails(v).every((e) => EMAIL.test(e)),
      'Check the email addresses. Separate them with commas.',
    )
    .refine((v) => splitEmails(v).length <= 20, 'Send it to 20 people or fewer'),
  format: z.enum(['PDF', 'EXCEL', 'EMAIL'], { message: 'Choose a format' }),
});

export type NewReportValues = z.infer<typeof newReportSchema>;
