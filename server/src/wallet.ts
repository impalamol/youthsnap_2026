import type { DB } from './db.ts';
import { HttpError, ageOn } from './lib.ts';

/*
 * Money people earn. Every amount is in paise (1 rupee = 100), so nothing is lost by rounding. The balance is never
 * stored: it is the sum of a person's lines in wallet_entries, and lines are only added, never changed.
 */
export const FEE_PERCENT = 2;
/** GST is charged on the platform fee, not on what the person earned. */
export const GST_PERCENT = 18;
export const MIN_WITHDRAWAL = 100_00;
export const MAX_WITHDRAWAL = 50_000_00;
export const MAX_REWARD = 100_000_00;

/** What reaches the person's bank account when they take out `amount`. */
export function split(amount: number) {
  const fee = Math.round((amount * FEE_PERCENT) / 100);
  const gst = Math.round((fee * GST_PERCENT) / 100);
  return { amount, fee, gst, payout: amount - fee - gst };
}

export const balanceOf = (db: DB, userId: number) =>
  (db.prepare('SELECT COALESCE(SUM(amount), 0) n FROM wallet_entries WHERE user_id = ?').get(userId) as { n: number }).n;

export interface NewEntry {
  userId: number;
  /** gift: from a person. reward: from YouthSnap. returned: a withdrawal that couldn't be paid. */
  kind: 'gift' | 'reward' | 'withdrawal' | 'returned';
  amount: number;
  fromId?: number;
  note?: string;
  /** Unique name of the event. The same event sent twice (a double tap, a repeated message from a bank) counts once. */
  ref: string;
}

/** Owner's decision: no money for children. What somebody got before that waits until they are 18. */
export const mayEarn = (db: DB, userId: number) => ageOn((db.prepare('SELECT dob FROM users WHERE id = ?').get(userId) as { dob: string }).dob) >= 18;

/** Adds one line. False when this event was already counted. Gifts may only come from a confirmed payment. */
export function addEntry(db: DB, e: NewEntry): boolean {
  if ((e.kind === 'gift' || e.kind === 'reward') && !mayEarn(db, e.userId)) throw new HttpError(403, 'People under 18 can’t earn money on YouthSnap.');
  if (!Number.isSafeInteger(e.amount) || e.amount === 0 || e.amount < 0 !== (e.kind === 'withdrawal')) throw new Error('Wrong amount');
  const { changes } = db
    .prepare('INSERT INTO wallet_entries (user_id, kind, amount, from_id, note, ref) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (ref) DO NOTHING')
    .run(e.userId, e.kind, e.amount, e.fromId ?? null, e.note ?? null, e.ref);
  return changes > 0;
}

export type Destination = { method: 'upi'; upi: string } | { method: 'bank'; name: string; account: string; ifsc: string };
/** Enough to recognise it, not enough to use it. */
export const masked = (d: Destination) => (d.method === 'upi' ? d.upi.replace(/^(.{2}).*(@.*)$/, '$1•••$2') : `account •••${d.account.slice(-4)}`);

/** Told by YouthSnap itself, so the person is their own "actor". */
export const tellWallet = (db: DB, userId: number, type: 'reward' | 'withdrawal_started' | 'withdrawal_paid' | 'withdrawal_returned') =>
  db.prepare('INSERT INTO notifications (user_id, actor_id, type) VALUES (?1, ?1, ?2)').run(userId, type);
