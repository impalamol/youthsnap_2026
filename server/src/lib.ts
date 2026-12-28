import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DB } from './db.ts';

export const MIN_AGE = 13;
export const OTP_TTL_MS = 3 * 60 * 1000; // spec: recovery code valid for 3 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const MAX_HASHTAGS = 30;
export const REEL_MAX_MS = 60_000;
export const TWO_MINUTE_STORY_MAX_MS = 120_000;

/** Media must be something uploaded here: outside URLs would let an author log viewers' IP addresses. */
export const UPLOAD_PATH = /^\/uploads\/[A-Za-z0-9._-]+$/;
export const VOICE_PATH = /^\/uploads\/[A-Za-z0-9_-]+\.(m4a|weba)$/;
export const VOICE_MAX_MS = 120_000;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---- passwords & tokens ----------------------------------------------------

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const DAY_MS = 24 * 60 * 60_000;
/** A session ends after this long without use, or after a year in any case. */
const SESSION_IDLE_MS = 90 * DAY_MS;
const SESSION_MAX_MS = 365 * DAY_MS;

export function createSession(db: DB, userId: number): string {
  const { until } = db.prepare("SELECT CASE WHEN suspended_until > datetime('now') THEN suspended_until END until FROM users WHERE id = ?").get(userId) as { until: string | null };
  if (until) {
    throw new HttpError(403, `This account is suspended${until.startsWith('9999') ? '' : ` until ${until.slice(8, 10)}-${until.slice(5, 7)}-${until.slice(0, 4)}`} for breaking the community rules.`);
  }
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, last_used_at) VALUES (?, ?, ?)').run(sha256(token), userId, Date.now());
  return token;
}

// ---- OTP -------------------------------------------------------------------

export type OtpPurpose = 'verify' | 'reset';

/**
 * Delivers an OTP. Real SMS / email providers (MSG91, AWS SES, etc.) plug in here;
 * in development the code is only logged.
 */
export type OtpSender = (to: { email?: string; mobile?: string }, code: string, purpose: OtpPurpose | 'withdraw') => void;

export const consoleOtpSender: OtpSender = (to, code, purpose) => {
  console.log(`[otp] ${purpose} code for ${[to.email, to.mobile].filter(Boolean).join(' / ')}: ${code}`);
};

/** Real people need a real SMS / email provider, so a server that isn't for development doesn't start without one. */
export function otpSender(isDev: boolean): OtpSender {
  if (isDev) return consoleOtpSender;
  throw new Error('No SMS or email provider is set up yet, so nobody would get their login code. Use `npm run dev` for development.');
}

export function issueOtp(db: DB, userId: number, purpose: OtpPurpose): string {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare('UPDATE otps SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0').run(userId, purpose);
  db.prepare('INSERT INTO otps (user_id, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?)').run(
    userId,
    purpose,
    sha256(code),
    Date.now() + OTP_TTL_MS,
  );
  return code;
}

/** Consumes a valid OTP or throws. Wrong guesses count against the code. */
export function consumeOtp(db: DB, userId: number, purpose: OtpPurpose, code: string): void {
  const otp = db
    .prepare(
      'SELECT id, code_hash, expires_at, attempts FROM otps WHERE user_id = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1',
    )
    .get(userId, purpose) as { id: number; code_hash: string; expires_at: number; attempts: number } | undefined;

  if (!otp || otp.expires_at < Date.now() || otp.attempts >= OTP_MAX_ATTEMPTS) {
    throw new HttpError(400, 'Code expired. Please request a new one.');
  }
  if (otp.code_hash !== sha256(code)) {
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(otp.id);
    throw new HttpError(400, 'Incorrect code.');
  }
  db.prepare('UPDATE otps SET used = 1 WHERE id = ?').run(otp.id);
}

/**
 * One way to write a mobile number (+919812345678), so the same phone can't hold several accounts. Spaces and dashes
 * don't matter, and a number without a country code is Indian. Null when it isn't a mobile number.
 */
export function mobileNumber(text: string): string | null {
  const plain = text.trim().replace(/[\s().-]/g, '');
  const indian = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(plain);
  if (indian) return `+91${indian[1]}`;
  return /^\+(?!91|0)\d{8,15}$/.test(plain) ? plain : null;
}

// ---- auth middleware -------------------------------------------------------

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

export function authenticate(db: DB) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization');
    if (header?.startsWith('Bearer ')) {
      const token = sha256(header.slice(7));
      const row = db
        .prepare("SELECT user_id, last_used_at, unixepoch(created_at) * 1000 created FROM sessions WHERE token_hash = ?")
        .get(token) as { user_id: number; last_used_at: number; created: number } | undefined;
      const now = Date.now();
      if (row && (now - row.last_used_at > SESSION_IDLE_MS || now - row.created > SESSION_MAX_MS)) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(token);
      } else if (row) {
        req.userId = row.user_id;
        // Once a day is exact enough, and saves a write on every request.
        if (now - row.last_used_at > DAY_MS) db.prepare('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?').run(now, token);
      }
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.userId) throw new HttpError(401, 'Please log in.');
  next();
}

/** Only for YouthSnap's own team. Others get "Not found", so the pages don't give themselves away. */
export function requireAdmin(db: DB) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.userId) throw new HttpError(401, 'Please log in.');
    if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_admin = 1').get(req.userId)) throw new HttpError(404, 'Not found.');
    next();
  };
}

/** The logged-in user id. Only call behind requireAuth. */
export const me = (req: Request) => req.userId as number;

// ---- misc ------------------------------------------------------------------

/**
 * Age in whole years. "Today" is the date in India (UTC+5:30), so a birthday starts at midnight
 * there and not at 5:30 in the morning.
 */
export function ageOn(dob: string, now = new Date()): number {
  const today = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const birth = new Date(`${dob}T00:00:00Z`);
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    today.getUTCMonth() < birth.getUTCMonth() ||
    (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age--;
  return age;
}

/** The latest birth date of somebody who is 18, by the same Indian calendar. For SQL; `now` is a UTC time in SQL. */
export const adultBornBy = (now = "'now'") => `date(${now}, '+330 minutes', '-18 years')`;

export type AgeGroup = '13-17' | '18-25' | '26+';
export function ageGroupOf(dob: string): AgeGroup {
  const age = ageOn(dob);
  return age < 18 ? '13-17' : age <= 25 ? '18-25' : '26+';
}

/** Hashtags in any script — letters, combining marks (Devanagari matras), digits, underscore. */
export function extractHashtags(text: string): string[] {
  const tags = new Set<string>();
  for (const match of text.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)) tags.add(match[1].toLowerCase());
  return [...tags];
}

/** Snapnames written as @name, without a full stop that ends the sentence. */
export function extractMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/@([A-Za-z0-9_.]+)/g)].map((m) => m[1].replace(/\.+$/, '').toLowerCase()))].filter(Boolean);
}

/** Whether the text has one of these words or phrases in it, as whole words, in any script. */
export function containsWord(text: string, words: string[]): boolean {
  if (!words.length) return false;
  const escaped = words.map((w) => w.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'iu').test(text.normalize('NFC'));
}

/** With a letter: a name of digits only could be somebody else's mobile number, and people log in with both. */
export const SNAPNAME_PATTERN = /^(?=.*[a-z])[a-z0-9._]{3,30}$/;

/** Names that would look like YouthSnap itself. */
const OFFICIAL = /youth[._]*snap|^(admin|administrator|support|help|helpdesk|official|team|staff|moderator|security|safety)$/;
export const isOfficialName = (name: string) => OFFICIAL.test(name.replace(/^[._]+|[._]+$/g, ''));

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ru', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ru', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
/** Marathi and Hindi names in Latin letters, the way people usually write them: श्रद्धा becomes shraddha. */
export function latin(text: string): string {
  const letters = [...text.normalize('NFD').replace(/\u093c/g, '')];
  return letters
    .map((c, i) => {
      if (c in VOWELS) return VOWELS[c];
      if (c === 'ं' || c === 'ँ') return 'n';
      if (!(c in CONSONANTS)) return c;
      const next = letters[i + 1];
      // A consonant is said with an "a", unless a vowel sign or a joined letter follows. At the
      // end of a word it is only said after a joined letter: आदित्य is aditya, but विशाल is vishal.
      const ends = !next || !/\p{Script=Devanagari}/u.test(next);
      const silent = ends ? letters[i - 1] !== '्' : next === '्' || /[\u093e-\u094c]/.test(next);
      return CONSONANTS[c] + (silent ? '' : 'a');
    })
    .join('')
    .replace(/[्ः]/g, '');
}

export function snapnameSuggestions(db: DB, first: string, last: string, count = 4): string[] {
  const clean = (s: string) => latin(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const f = clean(first) || 'youth';
  const l = clean(last);
  const bases = [l ? `${f}.${l}` : f, l ? `${f}_${l}` : `${f}_ys`, l ? `${f}${l}` : `${f}snap`, `${f}.snaps`];
  const taken = db.prepare('SELECT 1 FROM users WHERE snapname = ?');
  const result: string[] = [];
  for (let i = 0; result.length < count && i < 50; i++) {
    const base = bases[i % bases.length].slice(0, 25);
    const candidate = i < bases.length ? base : `${base}${randomInt(10, 9999)}`;
    if (SNAPNAME_PATTERN.test(candidate) && !isOfficialName(candidate) && !result.includes(candidate) && !taken.get(candidate)) {
      result.push(candidate);
    }
  }
  return result;
}

/** Notifications people can turn off. Requests, logins, reminders and awards always arrive. */
export const NOTIFICATION_GROUPS = {
  likes: ['like', 'comment_like', 'reshare', 'story_like'],
  comments: ['comment', 'reply', 'story_reply', 'discussion_reply'],
  follows: ['follow', 'follow_accepted'],
  tags: ['tag', 'mention'],
  invites: ['challenge', 'discussion_invite', 'meeting'],
  challenges: ['challenge_entry'],
  photos: ['photo_update'],
} as const satisfies Record<string, readonly string[]>;
export type NotificationGroup = keyof typeof NOTIFICATION_GROUPS;
export const NOTIFICATION_GROUP_NAMES = Object.keys(NOTIFICATION_GROUPS) as [NotificationGroup, ...NotificationGroup[]];

export function notify(db: DB, userId: number, actorId: number, type: string, entityId?: number) {
  if (userId === actorId) return;
  const group = NOTIFICATION_GROUP_NAMES.find((g) => (NOTIFICATION_GROUPS[g] as readonly string[]).includes(type));
  if (group) {
    const { muted } = db.prepare('SELECT muted FROM users WHERE id = ?').get(userId) as { muted: string };
    if ((JSON.parse(muted) as string[]).includes(group)) return;
  }
  db.prepare('INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?, ?, ?, ?)').run(
    userId,
    actorId,
    type,
    entityId ?? null,
  );
}

export function isBlockedBetween(db: DB, a: number, b: number): boolean {
  return !!db
    .prepare(
      'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)',
    )
    .get(a, b, b, a);
}
