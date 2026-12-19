import { z } from 'zod';
import { SUPPORT_TOPICS } from '../models/SupportTicket';

const short = z.string().trim().max(200);

/** What the web app may tell us about the browser. Known keys only; nothing free-form. */
const browserInfo = z.strictObject({
  viewport: short.optional(), // "1440x900"
  screen: short.optional(),
  timezone: short.optional(),
  language: short.optional(),
  platform: short.optional(),
  path: short.optional(), // the SpendWise screen they were on, e.g. "/savings"
  appVersion: short.optional(),
  devicePixelRatio: z.number().min(0).max(10).optional(),
});

/** Multipart text fields arrive as strings; `browser` is a JSON string. */
const browserField = z
  .string()
  .max(1024, 'Browser info must be under 1 KB')
  .transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Browser info must be JSON' });
      return z.NEVER;
    }
  })
  .pipe(browserInfo);

export const createTicketBody = z.strictObject({
  topic: z.enum(SUPPORT_TOPICS, `Topic must be one of: ${SUPPORT_TOPICS.join(', ')}`),
  message: z
    .string('Say what you need help with')
    .trim()
    .min(10, 'Tell us a little more (at least 10 characters)')
    .max(2000, 'Keep the message under 2000 characters'),
  browser: browserField.optional(),
});

export type CreateTicketBody = z.infer<typeof createTicketBody>;
