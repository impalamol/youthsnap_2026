import { createTransport } from 'nodemailer';
import { OTP_TTL_MS, type OtpSender } from './lib.ts';

/** Codes and invitations go by email only (owner's decision, December 2026). No SMS. */
export type SendMail = (to: string, subject: string, text: string) => Promise<void>;

const SECONDS = 1000;
/** Addresses that can't exist: the demo people have them. */
const NOBODY_THERE = /[@.](example\.(com|org|net)|example|test|invalid|localhost)$/i;

/** From MAIL_HOST, MAIL_PORT, MAIL_USER, MAIL_PASSWORD and MAIL_FROM, see .env.example. Null when nothing is set up. */
export function mailFrom(env: NodeJS.ProcessEnv): SendMail | null {
  const { MAIL_HOST: host, MAIL_USER: user, MAIL_PASSWORD: pass } = env;
  if (!host && !user && !pass) return null;
  if (!host || !user || !pass) throw new Error('Email is only half set up. MAIL_HOST, MAIL_USER and MAIL_PASSWORD are all needed, see .env.example.');
  const port = Number(env.MAIL_PORT || 465);
  const from = env.MAIL_FROM || `YouthSnap <${user}>`;
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: true, // never the password or a code over an open line
    // Google shows its app passwords in four groups.
    auth: { user, pass: host.endsWith('gmail.com') ? pass.replace(/\s/g, '') : pass },
    pool: true,
    connectionTimeout: 10 * SECONDS,
    greetingTimeout: 10 * SECONDS,
    socketTimeout: 20 * SECONDS,
  });
  return async (to, subject, text) => {
    if (NOBODY_THERE.test(to)) return;
    await transport.sendMail({ from, to, subject, text });
  };
}

const MINUTES = OTP_TTL_MS / 60_000;
const WHAT = {
  verify: { subject: 'Your YouthSnap code', use: 'Enter this code in the app to finish making your account:' },
  reset: { subject: 'Your code for a new password', use: 'Enter this code in the app to choose a new password:' },
  withdraw: { subject: 'Your code to withdraw money', use: 'Enter this code in the app to withdraw money from YouthSnap:' },
};

/**
 * Not waited for: the app gets its answer at once, and "forgot password" takes as long for an address we don't know.
 * Mail servers fail for a moment now and then, so it is tried twice.
 */
export const mailOtp = (send: SendMail): OtpSender => (to, code, purpose) => {
  const { subject, use } = WHAT[purpose];
  const text = `${use}\n\n${code}\n\nIt works for ${MINUTES} minutes. Never tell it to anyone, YouthSnap will not ask you for it.\n\nIf this wasn't you, you can ignore this email.`;
  const go = () => send(to.email, subject, text);
  void go()
    .catch(go)
    .catch((err: Error) => console.error(`A ${purpose} code could not be emailed: ${err.message}`));
};
