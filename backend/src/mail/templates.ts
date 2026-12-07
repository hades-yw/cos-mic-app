import type { Mail } from './mailer.js';

/**
 * Plain-text emails, English then 简体中文. We don't know the reader's language,
 * and a short email is cheap to read twice.
 */
export function orderPaidMail(to: string, eventName: string, link: string): Mail {
  return {
    to,
    subject: `Your tickets for ${eventName} · 您的门票 ${eventName}`,
    text: [
      `Thanks for your order for ${eventName}.`,
      `Your tickets and QR codes are here. Keep this email, you'll need them at the event:`,
      link,
      '',
      `感谢您订购 ${eventName}。`,
      `您的门票和二维码在这里，请保留此邮件，活动现场需要出示：`,
      link,
    ].join('\n'),
  };
}

export function invitationMail(to: string, organizerName: string, link: string): Mail {
  return {
    to,
    subject: `Join ${organizerName} on Cos-Mic · 加入 ${organizerName}`,
    text: [
      `${organizerName} invited you to their team on Cos-Mic.`,
      `Open this link, sign in or create an account with this email address, and you're in:`,
      link,
      '',
      `${organizerName} 邀请您加入其 Cos-Mic 团队。`,
      `请打开链接，使用此邮箱登录或注册即可加入：`,
      link,
    ].join('\n'),
  };
}

export function magicLinkMail(to: string, link: string): Mail {
  return {
    to,
    subject: 'Your Cos-Mic sign-in link · 登录链接',
    text: [
      `Use this link to sign in. It works once and expires in 5 minutes:`,
      link,
      '',
      `请使用此链接登录。链接仅可使用一次，5 分钟内有效：`,
      link,
    ].join('\n'),
  };
}
