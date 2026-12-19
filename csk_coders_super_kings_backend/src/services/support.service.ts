import { env } from '../config/env';
import { writeAudit } from '../lib/audit';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { Merchant, SupportTicket, User } from '../models';
import { ticketNumber, type SupportTopic } from '../models/SupportTicket';
import type { CreateTicketBody } from '../validators/support';

export interface TicketActor {
  userId: string;
  email: string;
  requestId: string | null;
}

export interface Screenshot {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

const TOPIC_LABEL: Record<SupportTopic, string> = {
  BILLING: 'Billing',
  DATA_SYNC: 'Data sync',
  SAVINGS: 'Savings',
  ACCOUNT_ACCESS: 'Account access',
  BUG: 'Something is broken',
  OTHER: 'Other',
};

export const serializeTicket = (t: SupportTicket) => ({
  id: t.id,
  ticketNumber: ticketNumber(t.ticketNo),
  topic: t.topic,
  status: t.status,
  hasScreenshot: t.screenshotBytes != null,
  createdAt: t.createdAt.toISOString(),
});

export async function createTicket(
  who: TicketActor,
  merchantId: string | null,
  input: CreateTicketBody,
  file: Screenshot | undefined,
  userAgent: string | undefined,
) {
  const t = await SupportTicket.create({
    userId: who.userId,
    merchantId,
    topic: input.topic,
    message: input.message,
    screenshot: file?.buffer ?? null,
    screenshotMime: file?.mimetype ?? null,
    screenshotBytes: file?.size ?? null,
    userAgent: userAgent ? userAgent.slice(0, 500) : null,
    browserInfo: input.browser ?? null,
  });

  await writeAudit(
    { merchantId: null, actorId: who.userId, requestId: who.requestId },
    'support_ticket.create',
    'SupportTicket',
    t.id,
    `Support ticket ${ticketNumber(t.ticketNo)} (${TOPIC_LABEL[input.topic]})`,
    { ticketNumber: ticketNumber(t.ticketNo), topic: input.topic, merchantId, hasScreenshot: !!file, screenshotBytes: file?.size ?? null },
  );

  await sendTicketMails(t, who, merchantId, file).catch((err: Error) =>
    logger.error({ err: err.message, requestId: who.requestId, ticketId: t.id }, 'support ticket mail failed'),
  );
  return t;
}

async function sendTicketMails(t: SupportTicket, who: TicketActor, merchantId: string | null, file: Screenshot | undefined) {
  const [user, merchant] = await Promise.all([
    User.findById(who.userId),
    merchantId ? Merchant.findById(merchantId) : Promise.resolve(null),
  ]);
  const no = ticketNumber(t.ticketNo);
  const topic = TOPIC_LABEL[t.topic];
  const browser = t.browserInfo
    ? Object.entries(t.browserInfo).map(([k, v]) => `  ${k}: ${v}`).join('\n')
    : '  (not sent)';

  const ext = file?.mimetype === 'image/png' ? 'png' : 'jpg';
  await sendMail({
    to: env.SUPPORT_EMAIL,
    subject: `[${no}] ${topic} from ${user?.name ?? who.email}`,
    text: [
      `Ticket: ${no}`,
      `From: ${user?.name ?? ''} <${who.email}>`,
      `Company: ${merchant ? `${merchant.name} (${merchant.slug})` : 'none selected'}`,
      `Topic: ${topic}`,
      '',
      t.message,
      '',
      `User agent: ${t.userAgent ?? '(not sent)'}`,
      'Browser:',
      browser,
      `Screenshot: ${file ? `attached (${file.size} bytes)` : 'none'}`,
    ].join('\n'),
    attachments: file ? [{ filename: `${no}-screenshot.${ext}`, content: file.buffer, contentType: file.mimetype }] : undefined,
  });

  await sendMail({
    to: who.email,
    subject: `We got your request — ${no}`,
    text: [
      `Hi ${user?.name ?? 'there'},`,
      '',
      `Thanks for getting in touch. Your request is ticket ${no} (${topic}), and our support team will reply by e-mail.`,
      '',
      'What you sent:',
      t.message.length > 500 ? `${t.message.slice(0, 500)}…` : t.message,
      '',
      `If you write to us about it again, mention ${no}.`,
      '— SpendWise support',
    ].join('\n'),
  });
}
