import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface Mail {
  to: string;
  subject: string;
  /** Always set: it is what the console transport prints and what plain-text mail clients show. */
  text: string;
  /** Optional styled version; clients that can show it prefer it over `text`. */
  html?: string;
  attachments?: MailAttachment[];
}

/** Everything "sent" while NODE_ENV=test, for assertions. */
export const outbox: Mail[] = [];

/** The last 50 mails "sent" while NODE_ENV=development, for the dev-only GET /api/dev/otp. */
export const devOutbox: Mail[] = [];

let smtp: Transporter | undefined;

/** True when real mail can be sent (SMTP_URL, or SMTP_HOST). */
export const smtpConfigured = () => Boolean(env.SMTP_URL || env.SMTP_HOST);

function transport(): Transporter {
  if (smtp) return smtp;
  smtp = env.SMTP_URL
    ? nodemailer.createTransport(env.SMTP_URL)
    : nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        // 465 is implicit TLS; other ports start plain and upgrade with STARTTLS
        secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : env.SMTP_PORT === 465,
        requireTLS: env.NODE_ENV === 'production',
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
  return smtp;
}

/** Called at start-up: says clearly whether mail will really be sent. Never logs the password. */
export async function checkMailTransport(): Promise<void> {
  if (!smtpConfigured()) {
    const msg = 'No SMTP settings: verification and reset mail is printed to the console, not sent.';
    if (env.NODE_ENV === 'production') throw new Error('Mail transport not configured: set SMTP_URL or SMTP_HOST');
    logger.info(msg);
    return;
  }
  try {
    await transport().verify();
    logger.info({ host: env.SMTP_HOST ?? 'SMTP_URL' }, 'SMTP connection OK');
  } catch (err) {
    const msg = `SMTP check failed: ${(err as Error).message}`;
    if (env.NODE_ENV === 'production') throw new Error(msg);
    logger.warn(msg);
  }
}

/**
 * test: collected in `outbox`.  SMTP set: sent over SMTP.
 * development without SMTP: printed to the console (the body, so you can read the code).
 * production without SMTP: an error, rather than silently dropping verification mail.
 */
export async function sendMail(mail: Mail): Promise<void> {
  if (env.NODE_ENV === 'test') {
    outbox.push(mail);
    return;
  }
  if (env.NODE_ENV === 'development') {
    devOutbox.push(mail);
    if (devOutbox.length > 50) devOutbox.shift();
  }
  if (smtpConfigured()) {
    await transport().sendMail({ from: env.MAIL_FROM, ...mail });
    return;
  }
  if (env.NODE_ENV === 'production') throw new Error('Mail transport not configured: set SMTP_URL or SMTP_HOST');
  logger.info({ to: mail.to, subject: mail.subject }, 'mail (console transport)');
  const files = mail.attachments?.map((a) => `[attachment: ${a.filename}, ${a.content.length} bytes]`).join('\n');
  console.log(`\n--- mail to ${mail.to}: ${mail.subject}\n${mail.text}${files ? `\n${files}` : ''}\n---\n`);
}
