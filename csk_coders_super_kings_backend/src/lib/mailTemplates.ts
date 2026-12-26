import type { Mail } from './mailer';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** One simple, inline-styled layout so every mail looks the same in any mail client. */
function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f6fa;font-family:Arial,Helvetica,sans-serif;color:#1a1d2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:12px;padding:28px">
<tr><td style="font-size:18px;font-weight:700;color:#4338ca;padding-bottom:16px">SpendWise AI</td></tr>
<tr><td style="font-size:20px;font-weight:700;padding-bottom:12px">${esc(title)}</td></tr>
<tr><td style="font-size:14px;line-height:1.6">${bodyHtml}</td></tr>
</table></td></tr></table></body></html>`;
}

/** The 6-digit sign-up code. */
export function verificationCodeMail(to: string, name: string, code: string, minutes: number, resend = false): Mail {
  const lead = resend ? 'Your new SpendWise verification code is' : 'Your SpendWise verification code is';
  return {
    to,
    subject: 'Your SpendWise verification code',
    text: `Hi ${name},\n\n${lead} ${code}.\nIt expires in ${minutes} minutes. If you didn't try to sign up, ignore this email.\n`,
    html: layout(
      'Verify your email',
      `<p>Hi ${esc(name)},</p><p>${esc(lead)}:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${esc(code)}</p>
<p style="color:#5b6075">It expires in ${minutes} minutes. If you didn't try to sign up, ignore this email.</p>`,
    ),
  };
}

/** The "set a new password" link. */
export function passwordResetMail(to: string, name: string, link: string, minutes: number): Mail {
  return {
    to,
    subject: 'Reset your SpendWise password',
    text:
      `Hi ${name},\n\nUse this link to set a new password:\n${link}\n\n` +
      `The link works for ${minutes} minutes. If you did not ask for this, you can ignore this email.`,
    html: layout(
      'Reset your password',
      `<p>Hi ${esc(name)},</p><p>Use the button to set a new password. The link works for ${minutes} minutes.</p>
<p style="margin:20px 0"><a href="${esc(link)}" style="background:#4338ca;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;display:inline-block">Set a new password</a></p>
<p style="color:#5b6075;word-break:break-all">Or paste this into your browser:<br>${esc(link)}</p>
<p style="color:#5b6075">If you did not ask for this, you can ignore this email.</p>`,
    ),
  };
}

/** Sent after a successful reset. */
export function passwordChangedMail(to: string, name: string): Mail {
  return {
    to,
    subject: 'Your SpendWise password was changed',
    text: `Hi ${name},\n\nYour password was just changed and you were signed out on other devices. If this was not you, reset it again right away.`,
    html: layout(
      'Your password was changed',
      `<p>Hi ${esc(name)},</p><p>Your password was just changed and you were signed out on other devices.</p>
<p style="color:#5b6075">If this was not you, reset it again right away.</p>`,
    ),
  };
}

/** Tells someone who uses an app what the company decided about it (block, or move to another app). */
export function appDecisionMail(to: string, company: string, title: string, body: string): Mail {
  return {
    to,
    subject: `${company}: ${title}`,
    text: `${title}\n\n${body}\n\nQuestions? Reply to your IT or procurement team.\n`,
    html: layout(title, `<p>${esc(body)}</p><p style="color:#5b6075">Questions? Reply to your IT or procurement team.</p>`),
  };
}

/** A renewal's notice date is coming up: what it costs, what we suggest, and the .ics to put it in a calendar. */
export function renewalReminderMail(to: string, company: string, title: string, body: string, link: string, ics: { filename: string; text: string }): Mail {
  return {
    to,
    subject: `${company}: ${title}`,
    text: `${title}\n\n${body}\n\nDecide in SpendWise: ${link}\n`,
    html: layout(title, `<p>${esc(body)}</p><p><a href="${esc(link)}">Decide in SpendWise</a></p>`),
    attachments: [{ filename: ics.filename, content: Buffer.from(ics.text, 'utf8'), contentType: 'text/calendar; charset=utf-8' }],
  };
}

/** A contract's notice deadline is coming up. */
export function contractReminderMail(to: string, company: string, title: string, body: string, link: string): Mail {
  return {
    to,
    subject: `${company}: ${title}`,
    text: `${title}\n\n${body}\n\nReview in SpendWise: ${link}\n`,
    html: layout(
      title,
      `<p>${esc(body)}</p><p style="margin:20px 0"><a href="${esc(link)}" style="background:#4338ca;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;display:inline-block">Review contract</a></p>`,
    ),
  };
}

/** Sent after "sign out on all devices": when, which device asked, and a way back in if it wasn't them. */
export function signedOutEverywhereMail(to: string, name: string, when: string, device: string, resetLink: string): Mail {
  return {
    to,
    subject: 'You signed out of SpendWise on all devices',
    text:
      `Hi ${name},

You signed out of SpendWise on all devices on ${when}. The request came from: ${device}.

` +
      `If this wasn't you, reset your password right away:
${resetLink}
`,
    html: layout(
      'You signed out of SpendWise on all devices',
      `<p>Hi ${esc(name)},</p><p>You signed out of SpendWise on all devices on <strong>${esc(when)}</strong>.</p>
<p style="color:#5b6075">The request came from: ${esc(device)}.</p>
<p>If this wasn't you, reset your password right away.</p>
<p style="margin:20px 0"><a href="${esc(resetLink)}" style="background:#4338ca;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;display:inline-block">Reset my password</a></p>
<p style="color:#5b6075;word-break:break-all">Or paste this into your browser:<br>${esc(resetLink)}</p>`,
    ),
  };
}
