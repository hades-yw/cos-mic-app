import { createTransport, type Transporter } from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Public URL of the frontend, for links inside emails. */
export const appUrl = () =>
  (process.env.APP_URL ?? (process.env.TRUSTED_ORIGINS ?? 'http://localhost:3001').split(',')[0]).trim().replace(/\/$/, '');

let transport: Transporter | undefined;

/**
 * Sends through any SMTP server (set SMTP_URL, e.g. smtps://user:pass@smtp.example.com:465).
 * With no SMTP_URL the email is only logged, which is what local development
 * and tests want. Callers should treat a failure as "couldn't notify", never as
 * a reason to fail what they were doing.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const url = process.env.SMTP_URL;
  if (!url) {
    console.log(`[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
    return;
  }
  transport ??= createTransport(url);
  await transport.sendMail({
    from: process.env.MAIL_FROM ?? 'Cos-Mic <no-reply@localhost>',
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
  });
}

/** Fire and forget. Logs instead of throwing. */
export function sendMailSafely(mail: Mail): void {
  sendMail(mail).catch((e) => console.error(`[mail] failed to send "${mail.subject}" to ${mail.to}`, e));
}
