import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { BETA_MIN_AGE, openInvitation, useInvitation } from '../invitations.ts';
import {
  HttpError,
  MIN_AGE,
  SNAPNAME_PATTERN,
  ageOn,
  consumeOtp,
  createSession,
  hashPassword,
  isOfficialName,
  issueOtp,
  me,
  mobileNumber,
  requireAuth,
  sha256,
  snapnameSuggestions,
  verifyPassword,
  type OtpSender,
} from '../lib.ts';
import { authLimits } from '../limits.ts';
import { selfView, type UserRow } from '../views.ts';

const mobile = z.string().max(30).transform((text, ctx) => {
  const number = mobileNumber(text);
  if (number) return number;
  ctx.addIssue({ code: 'custom', message: 'Enter a valid mobile number. Outside India, start with + and the country code.' });
  return z.NEVER;
});
/** After this long without the code, a sign-up no longer keeps its email, mobile number and SnapName from others. */
const UNFINISHED = '-1 hour';
/** The first ones anybody tries: one well-known word or keyboard row with some digits or signs around it. */
const COMMON_PASSWORDS = /^[\d\W_]*(password|passw0rd|qwerty|qwertyuiop|asdfgh|asdfghjkl|zxcvbnm|abc|abcd|abcdef|admin|welcome|iloveyou|india|indian|bharat|krishna|ganesh|sairam|youthsnap|letmein|test|user|login)[\d\W_]*$/i;
const WRONG_CODE = 'That code is wrong or has expired.';
/** Checked when the account doesn't exist, so the answer takes as long as for a real one. */
const NOBODY = hashPassword(randomBytes(16).toString('hex'));

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Za-z]/, 'Password needs a letter')
  .max(200, 'That password is too long.')
  .regex(/[0-9]/, 'Password needs a number')
  .refine((p) => !COMMON_PASSWORDS.test(p), 'That password is too easy to guess. Choose another one.');

const signupSchema = z.object({
  firstName: z.string().trim().min(1).max(40),
  lastName: z.string().trim().min(1).max(40),
  email: z.email(),
  mobile,
  snapname: z.string().trim().toLowerCase().regex(SNAPNAME_PATTERN, '3–30 letters, numbers, dots or underscores, with at least one letter').refine((name) => !isOfficialName(name), 'That Snapname is kept for YouthSnap. Choose another one.'),
  password,
  dob: z.iso.date(),
  gender: z.enum(['female', 'male']).optional(),
  invitation: z.string().max(40).default(''),
  acceptTerms: z.literal(true, { error: 'You must accept the Privacy Policy and Terms' }),
});

export interface AuthOptions {
  sendOtp: OtpSender;
  /** Include OTP codes in API responses. Development only. */
  exposeDevOtp: boolean;
  /** Only invited adults may sign up. */
  beta?: boolean;
}

/** The code was right, but the answer didn't reach the phone. */
const READY = 'Your account is ready. Log in to continue.';

export function authRoutes(db: DB, opts: AuthOptions) {
  const r = Router();
  const limits = authLimits();
  const minAge = opts.beta ? BETA_MIN_AGE : MIN_AGE;
  const network = (req: Request) => req.ip ?? 'unknown';

  /** consumeOtp, but giving up after too many wrong codes even if new ones keep being requested. */
  const checkCode = (userId: number, purpose: 'verify' | 'reset', code: string) => {
    limits.wrongCode.check(String(userId));
    try {
      consumeOtp(db, userId, purpose, code);
    } catch (err) {
      limits.wrongCode.add(String(userId));
      throw err;
    }
    limits.wrongCode.clear(String(userId));
  };

  const findByIdentifier = (identifier: string) =>
    db
      .prepare('SELECT * FROM users WHERE email = ?1 OR mobile = ?2 OR snapname = ?1 ORDER BY mobile = ?2 DESC')
      .get(identifier.trim(), mobileNumber(identifier)) as UserRow | undefined;

  const sendCode = (user: UserRow, purpose: 'verify' | 'reset') => {
    limits.sendCode.use(String(user.id));
    const code = issueOtp(db, user.id, purpose);
    opts.sendOtp({ email: user.email, mobile: user.mobile }, code, purpose);
    return opts.exposeDevOtp ? { devCode: code } : {};
  };

  /** What the sign-up page has to ask. */
  r.get('/start', (_req, res) => res.json({ inviteOnly: !!opts.beta, minAge }));

  const checkInvitation = (req: Request, code: string) => {
    limits.wrongInvitation.check(network(req));
    try {
      return openInvitation(db, code);
    } catch (err) {
      limits.wrongInvitation.add(network(req));
      throw err;
    }
  };
  r.post('/invitation', (req, res) => {
    checkInvitation(req, z.object({ code: z.string().max(40) }).parse(req.body).code);
    res.json({ ok: true });
  });

  r.get('/snapname-suggestions', (req, res) => {
    const first = String(req.query.first ?? '');
    const last = String(req.query.last ?? '');
    res.json({ suggestions: snapnameSuggestions(db, first, last) });
  });

  r.get('/snapname-available', (req, res) => {
    const name = String(req.query.name ?? '').toLowerCase();
    const valid = SNAPNAME_PATTERN.test(name) && !isOfficialName(name);
    const taken = valid && !!db.prepare('SELECT 1 FROM users WHERE snapname = ?').get(name);
    res.json({ available: valid && !taken, valid });
  });

  r.post('/signup', (req, res) => {
    const input = signupSchema.parse(req.body);
    limits.signupNetwork.check(network(req));
    limits.signupTaken.check(network(req));
    if (ageOn(input.dob) < minAge) {
      throw new HttpError(400, opts.beta ? `This first test is for people of ${minAge} and older.` : `You must be at least ${minAge} years old to join YouthSnap.`);
    }
    const invitation = opts.beta ? checkInvitation(req, input.invitation) : null;
    // Nobody can log in to an account before its code is entered, so there is nothing in it to lose.
    db.prepare(`DELETE FROM users WHERE (email = ? OR mobile = ? OR snapname = ?) AND verified = 0 AND created_at < datetime('now', '${UNFINISHED}')`).run(
      input.email,
      input.mobile,
      input.snapname,
    );
    // The answer to the first try was lost on the way, or one of the three was wrong and is corrected now: the same
    // person (two of them and the password are the same) goes on instead of reading "already registered".
    const same = db
      .prepare('SELECT * FROM users WHERE verified = 0 AND (email = ?1) + (mobile = ?2) + (snapname = ?3) >= 2 AND (email = ?1 OR mobile = ?2 OR snapname = ?3)')
      .get(input.email, input.mobile, input.snapname) as unknown as UserRow | undefined;
    const mine = same && verifyPassword(input.password, same.password_hash) ? same : undefined;
    const taken = mine && db.prepare('SELECT 1 FROM users WHERE id != ? AND (email = ? OR mobile = ? OR snapname = ?)').get(mine.id, input.email, input.mobile, input.snapname);
    if (mine && !taken) {
      db.prepare('UPDATE users SET first_name = ?, last_name = ?, dob = ?, is_private = ?, gender = ?, email = ?, mobile = ?, snapname = ?, invitation_id = ? WHERE id = ?').run(
        input.firstName, input.lastName, input.dob, ageOn(input.dob) < 18 ? 1 : 0, input.gender ?? null, input.email, input.mobile, input.snapname, invitation?.id ?? null, mine.id,
      );
      return void res.status(201).json({ userId: mine.id, ...sendCode({ ...mine, email: input.email, mobile: input.mobile }, 'verify') });
    }
    const clash = db
      .prepare('SELECT email, mobile, snapname FROM users WHERE (email = ? OR mobile = ? OR snapname = ?) AND id != ?')
      .get(input.email, input.mobile, input.snapname, mine?.id ?? 0) as Pick<UserRow, 'email' | 'mobile' | 'snapname'> | undefined;
    if (clash) {
      limits.signupTaken.add(network(req));
      const field =
        clash.snapname.toLowerCase() === input.snapname ? 'Snapname' : clash.mobile === input.mobile ? 'Mobile number' : 'Email';
      throw new HttpError(409, `${field} is already registered.`);
    }

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO users (first_name, last_name, email, mobile, snapname, password_hash, dob, is_private, gender, invitation_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.firstName, input.lastName, input.email, input.mobile, input.snapname, hashPassword(input.password), input.dob, ageOn(input.dob) < 18 ? 1 : 0, input.gender ?? null, invitation?.id ?? null); // teens start private
    limits.signupNetwork.add(network(req));
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid) as unknown as UserRow;
    res.status(201).json({ userId: user.id, ...sendCode(user, 'verify') });
  });

  r.post('/verify', (req, res) => {
    const { userId, code } = z.object({ userId: z.number().int(), code: z.string().length(6) }).parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!user) throw new HttpError(404, 'Account not found.');
    if (user.verified) throw new HttpError(409, READY);
    checkCode(user.id, 'verify', code);
    tx(db, () => {
      if (opts.beta) useInvitation(db, user.id);
      db.prepare('UPDATE users SET verified = 1 WHERE id = ?').run(user.id);
    });
    res.json({ token: createSession(db, user.id), user: selfView({ ...user, verified: 1 }) });
  });

  r.post('/resend', (req, res) => {
    const { userId } = z.object({ userId: z.number().int() }).parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!user) throw new HttpError(404, 'Nothing to verify.');
    if (user.verified) throw new HttpError(409, READY);
    res.json(sendCode(user, 'verify'));
  });

  r.post('/login', (req, res) => {
    const { identifier, password: pw } = z
      .object({ identifier: z.string().min(1), password: z.string().min(1) })
      .parse(req.body);
    const user = findByIdentifier(identifier);
    // Keyed by account, so switching between email, mobile and Snapname doesn't give extra tries.
    const account = user ? String(user.id) : `?${identifier.trim().toLowerCase().slice(0, 100)}`;
    const here = `${account}|${network(req)}`;
    limits.loginNetwork.check(network(req));
    limits.loginAnywhere.check(account);
    limits.loginHere.check(here);
    const right = verifyPassword(pw, user?.password_hash ?? NOBODY);
    if (!user || !right) {
      limits.loginNetwork.add(network(req));
      limits.loginAnywhere.add(account);
      limits.loginHere.add(here);
      throw new HttpError(401, 'Wrong email / mobile / snapname or password.');
    }
    limits.loginHere.clear(here);
    if (!user.verified) {
      res.status(403).json({ error: 'Please verify your account first.', userId: user.id, ...sendCode(user, 'verify') });
      return;
    }
    // Tells the person's other devices about the new login. Only the latest is worth keeping.
    const elsewhere = db.prepare('SELECT 1 FROM sessions WHERE user_id = ? LIMIT 1').get(user.id);
    db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'login'").run(user.id);
    if (elsewhere) db.prepare("INSERT INTO notifications (user_id, actor_id, type) VALUES (?1, ?1, 'login')").run(user.id);
    res.json({ token: createSession(db, user.id), user: selfView(user) });
  });

  r.post('/logout', (req, res) => {
    const header = req.header('authorization');
    if (header?.startsWith('Bearer ')) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(header.slice(7)));
    res.status(204).end();
  });

  /** Signs out every session of this account except the one asking. */
  r.post('/logout-others', requireAuth, (req, res) => {
    const token = sha256((req.header('authorization') ?? '').slice(7));
    const { changes } = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(me(req), token);
    res.json({ signedOut: Number(changes) });
  });

  /** Needs the current password, so a phone left unlocked isn't enough. Signs out every other phone. */
  r.post('/change-password', requireAuth, (req, res) => {
    const { current, newPassword } = z.object({ current: z.string().min(1, 'Enter your current password.').max(200), newPassword: password }).parse(req.body);
    limits.changePassword.check(String(me(req)));
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(me(req)) as unknown as UserRow;
    if (!verifyPassword(current, user.password_hash)) {
      limits.changePassword.add(String(user.id));
      throw new HttpError(400, 'Your current password is wrong.');
    }
    if (current === newPassword) throw new HttpError(400, 'Choose a password you don’t use now.');
    const token = sha256((req.header('authorization') ?? '').slice(7));
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, token);
    // Codes sent for the old password must not work any more.
    db.prepare("UPDATE otps SET used = 1 WHERE user_id = ? AND purpose = 'reset'").run(user.id);
    res.json({ ok: true });
  });

  r.post('/forgot', (req, res) => {
    const { identifier } = z.object({ identifier: z.string().min(1) }).parse(req.body);
    const user = findByIdentifier(identifier);
    // Same response whether or not the account exists, so this can't be used to probe for users.
    let dev = {};
    try {
      if (user) dev = sendCode(user, 'reset');
    } catch (err) {
      // Saying "too many tries" only for real accounts would give them away. No code is sent.
      if (!(err instanceof HttpError && err.status === 429)) throw err;
    }
    res.json({ sent: true, ...dev });
  });

  r.post('/reset', (req, res) => {
    const { identifier, code, newPassword } = z
      .object({ identifier: z.string().min(1), code: z.string().length(6), newPassword: password })
      .parse(req.body);
    const user = findByIdentifier(identifier);
    if (!user) {
      // The same answers and the same limit as for a real account.
      const key = `?${identifier.trim().toLowerCase().slice(0, 100)}`;
      limits.wrongCode.use(key);
      throw new HttpError(400, WRONG_CODE);
    }
    try {
      checkCode(user.id, 'reset', code);
    } catch (err) {
      throw err instanceof HttpError && err.status === 400 ? new HttpError(400, WRONG_CODE) : err;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id); // sign out other devices
    // Strangers guessing the old password must not keep the owner out.
    limits.loginAnywhere.clear(String(user.id));
    limits.loginHere.clear(`${user.id}|${network(req)}`);
    res.json({ ok: true });
  });

  return r;
}
