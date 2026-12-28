import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, OTP_MAX_ATTEMPTS, OTP_TTL_MS, ageOn, me, requireAdmin, requireAuth, sha256, verifyPassword, type OtpSender } from '../lib.ts';
import { Limiter } from '../limits.ts';
import { authorView, type UserRow } from '../views.ts';
import { FEE_PERCENT, GST_PERCENT, MAX_REWARD, MAX_WITHDRAWAL, MIN_WITHDRAWAL, addEntry, balanceOf, masked, split, tellWallet, type Destination, type NewEntry } from '../wallet.ts';

const LATER = 'You can withdraw money after the first test of YouthSnap. Your balance is kept.';
const PAGE = 30;
/** After this long another admin may take over a withdrawal that somebody started paying. */
const CLAIM_MS = 24 * 60 * 60_000;
const PEOPLE = 5;
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const destination = z.discriminatedUnion('method', [
  z.object({ method: z.literal('upi'), upi: z.string().trim().toLowerCase().max(100).regex(/^[a-z0-9._-]{2,64}@[a-z][a-z0-9]{1,30}$/, 'Enter a UPI ID like name@bank.') }),
  z.object({
    method: z.literal('bank'),
    name: z.string().trim().min(3, 'Enter the name on the bank account.').max(80),
    account: z.string().trim().regex(/^\d{9,18}$/, 'A bank account number has 9 to 18 digits.'),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC code looks like SBIN0001234.'),
  }),
]);

interface EntryRow {
  id: number;
  kind: NewEntry['kind'];
  amount: number;
  note: string | null;
  created_at: string;
  from_id: number | null;
}
interface WithdrawalRow {
  id: number;
  user_id: number | null;
  amount: number;
  fee: number;
  gst: number;
  payout: number;
  destination: string; // JSON of a Destination; only its masked text once it is settled
  status: 'pending' | 'paid' | 'returned';
  created_at: string;
  claimed_by: number | null;
  claimed_at: number | null;
}

interface RequestRow {
  amount: number;
  destination: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
}

export function walletRoutes(db: DB, opts: { sendOtp: OtpSender; exposeDevOtp: boolean; beta: boolean }): Router {
  const r = Router();
  const codesSent = new Limiter(5, 15 * 60_000);
  const passwordTries = new Limiter(5, 15 * 60_000);
  r.use(requireAuth);

  const entries = (userId: number, before: number, limit: number) =>
    (db.prepare('SELECT * FROM wallet_entries WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(userId, before, limit) as unknown as EntryRow[]).map((e) => {
      const from = e.kind === 'gift' && e.from_id && (db.prepare('SELECT * FROM users WHERE id = ?').get(e.from_id) as unknown as UserRow | undefined);
      return { id: e.id, kind: e.kind, amount: e.amount, note: e.note, createdAt: e.created_at, from: from ? authorView(from) : null };
    });

  r.get('/', (req, res) => {
    const sums = db
      .prepare(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'gift'), 0) gifts, COALESCE(SUM(amount) FILTER (WHERE kind = 'reward'), 0) rewards
         FROM wallet_entries WHERE user_id = ?`,
      )
      .get(me(req)) as { gifts: number; rewards: number };
    const people = db
      .prepare(
        `SELECT u.* FROM (SELECT from_id, MAX(id) latest FROM wallet_entries WHERE user_id = ? AND kind = 'gift' AND from_id IS NOT NULL GROUP BY from_id) g
         JOIN users u ON u.id = g.from_id ORDER BY g.latest DESC LIMIT ${PEOPLE}`,
      )
      .all(me(req)) as unknown as UserRow[];
    const waiting = db.prepare("SELECT * FROM withdrawals WHERE user_id = ? AND status = 'pending'").get(me(req)) as WithdrawalRow | undefined;
    const { dob } = db.prepare('SELECT dob FROM users WHERE id = ?').get(me(req)) as { dob: string };
    res.json({
      balance: balanceOf(db, me(req)),
      ...sums,
      people: people.map(authorView),
      last: entries(me(req), Number.MAX_SAFE_INTEGER, 1)[0] ?? null,
      waiting: waiting ? { payout: waiting.payout, to: masked(JSON.parse(waiting.destination) as Destination), createdAt: waiting.created_at } : null,
      isAdult: ageOn(dob) >= 18,
      withdrawalsOff: opts.beta,
      rules: { feePercent: FEE_PERCENT, gstPercent: GST_PERCENT, min: MIN_WITHDRAWAL, max: MAX_WITHDRAWAL },
    });
  });

  r.get('/entries', (req, res) => {
    const before = z.coerce.number().int().positive().default(Number.MAX_SAFE_INTEGER).parse(req.query.before);
    res.json({ entries: entries(me(req), before, PAGE) });
  });

  /** What has to be true both when asking for the code and when using it. */
  const checkAmount = (userId: number, amount: number) => {
    if (db.prepare("SELECT 1 FROM withdrawals WHERE user_id = ? AND status = 'pending'").get(userId)) throw new HttpError(409, 'Your last withdrawal is still on its way.');
    if (amount > balanceOf(db, userId)) throw new HttpError(400, 'That is more than your balance.');
  };

  /**
   * Step 1: amount, account and password. A code is sent for exactly this amount and account, so neither can be
   * changed afterwards. Asking again replaces it.
   */
  r.post('/withdraw/code', (req, res) => {
    if (opts.beta) throw new HttpError(403, LATER);
    const input = z
      .object({ amount: z.number().int().positive(), to: destination, password: z.string().min(1, 'Enter your password.'), via: z.enum(['mobile', 'email']) })
      .parse(req.body);
    const user = db.prepare('SELECT dob, password_hash, email, mobile FROM users WHERE id = ?').get(me(req)) as { dob: string; password_hash: string; email: string; mobile: string };
    if (ageOn(user.dob) < 18) throw new HttpError(403, 'You can withdraw money from the age of 18.');
    const key = String(me(req));
    passwordTries.check(key);
    if (!verifyPassword(input.password, user.password_hash)) {
      passwordTries.add(key);
      throw new HttpError(400, 'Wrong password.');
    }
    if (input.amount < MIN_WITHDRAWAL) throw new HttpError(400, `You can withdraw ${rupees(MIN_WITHDRAWAL)} or more.`);
    if (input.amount > MAX_WITHDRAWAL) throw new HttpError(400, `You can withdraw up to ${rupees(MAX_WITHDRAWAL)} at a time.`);
    checkAmount(me(req), input.amount);
    codesSent.use(key);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    db.prepare('INSERT OR REPLACE INTO withdrawal_requests (user_id, amount, destination, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)').run(
      me(req),
      input.amount,
      JSON.stringify(input.to),
      sha256(code),
      Date.now() + OTP_TTL_MS,
    );
    opts.sendOtp({ [input.via]: user[input.via] }, code, 'withdraw');
    const sentTo = input.via === 'mobile' ? `•••${user.mobile.slice(-4)}` : user.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2');
    res.json({ sentTo, to: masked(input.to), ...split(input.amount), ...(opts.exposeDevOtp ? { devCode: code } : {}) });
  });

  /** Step 2: the code. Only now the money leaves the balance. */
  r.post('/withdraw', (req, res) => {
    if (opts.beta) throw new HttpError(403, LATER);
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }).parse(req.body);
    const asked = db.prepare('SELECT * FROM withdrawal_requests WHERE user_id = ?').get(me(req)) as RequestRow | undefined;
    if (!asked || asked.expires_at < Date.now() || asked.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(400, 'Code expired. Please request a new one.');
    if (asked.code_hash !== sha256(code)) {
      db.prepare('UPDATE withdrawal_requests SET attempts = attempts + 1 WHERE user_id = ?').run(me(req));
      throw new HttpError(400, 'Incorrect code.');
    }
    const { amount, fee, gst, payout } = split(asked.amount);
    tx(db, () => {
      checkAmount(me(req), amount);
      db.prepare('DELETE FROM withdrawal_requests WHERE user_id = ?').run(me(req));
      const { lastInsertRowid: id } = db
        .prepare('INSERT INTO withdrawals (user_id, amount, fee, gst, payout, destination) VALUES (?, ?, ?, ?, ?, ?)')
        .run(me(req), amount, fee, gst, payout, asked.destination);
      addEntry(db, { userId: me(req), kind: 'withdrawal', amount: -amount, ref: `withdrawal:${id}` });
      tellWallet(db, me(req), 'withdrawal_started');
    });
    res.status(201).json({ amount, fee, gst, payout });
  });
  return r;
}

/** For YouthSnap's own team: giving rewards, and paying out. The money itself is sent outside the app. */
export function walletAdminRoutes(db: DB, beta = false): Router {
  const r = Router();
  r.use(requireAdmin(db));
  /** Who did what with a payout, kept for good. */
  const record = (adminId: number, action: string, id: number, userId?: number) =>
    db.prepare("INSERT INTO moderation_log (admin_id, action, target_type, target_id, author_id) VALUES (?, ?, 'withdrawal', ?, ?)").run(adminId, action, id, userId ?? null);

  r.post('/rewards', (req, res) => {
    if (beta) throw new HttpError(403, 'No prizes during the first test.');
    const input = z
      .object({
        snapname: z.string().trim().toLowerCase().min(1),
        amount: z.number().int().positive().max(MAX_REWARD, `A reward can be up to ${rupees(MAX_REWARD)}.`),
        note: z.string().trim().min(3, 'Say what it is for.').max(80),
        /** Made once by the app for each reward, so a double tap doesn't pay twice. */
        key: z.string().min(8).max(64),
      })
      .parse(req.body);
    const user = db.prepare('SELECT id FROM users WHERE snapname = ? AND verified = 1').get(input.snapname) as { id: number } | undefined;
    if (!user) throw new HttpError(404, 'Nobody has that SnapName.');
    if (user.id === me(req)) throw new HttpError(403, 'You can’t reward yourself.');
    const ref = `reward:${me(req)}:${input.key}`;
    tx(db, () => {
      if (addEntry(db, { userId: user.id, kind: 'reward', amount: input.amount, fromId: me(req), note: input.note, ref })) return tellWallet(db, user.id, 'reward');
      // Sent before. Fine if it is the same reward again; a different one must not look as if it was given.
      const before = db.prepare('SELECT user_id, amount, note FROM wallet_entries WHERE ref = ?').get(ref) as { user_id: number | null; amount: number; note: string };
      if (before.user_id !== user.id || before.amount !== input.amount || before.note !== input.note) {
        throw new HttpError(409, `Your reward before this one (${rupees(before.amount)}, ${before.note}) did go through. This one was not given. Press again to give it too.`);
      }
    });
    res.status(201).json({ ok: true });
  });

  r.get('/withdrawals', (req, res) => {
    const rows = db.prepare("SELECT * FROM withdrawals WHERE status = 'pending' ORDER BY id LIMIT 100").all() as unknown as WithdrawalRow[];
    res.json({
      withdrawals: rows.map((w) => {
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(w.user_id) as unknown as UserRow;
        const to = JSON.parse(w.destination) as Destination;
        const mine = w.claimed_by === me(req);
        const admin = w.claimed_by && !mine ? (db.prepare('SELECT snapname FROM users WHERE id = ?').get(w.claimed_by) as { snapname: string }).snapname : null;
        return {
          id: w.id,
          amount: w.amount,
          fee: w.fee,
          gst: w.gst,
          payout: w.payout,
          // Where to send it is only for the one admin who is paying it.
          to: mine ? to : null,
          masked: masked(to),
          paying: mine ? { me: true } : admin ? { me: false, snapname: admin, canTakeOver: Date.now() - (w.claimed_at ?? 0) > CLAIM_MS } : null,
          createdAt: w.created_at,
          author: authorView(user),
        };
      }),
    });
  });

  /** Before paying: "I am paying this one". Nobody else gets the account number from then on. */
  r.post('/withdrawals/:id/claim', (req, res) => {
    const id = Number(req.params.id);
    const w = db.prepare("SELECT user_id FROM withdrawals WHERE id = ? AND status = 'pending'").get(id) as { user_id: number } | undefined;
    if (!w) throw new HttpError(404, 'This withdrawal is settled already.');
    if (w.user_id === me(req)) throw new HttpError(403, 'Someone else has to settle your own withdrawal.');
    const before = db.prepare('SELECT claimed_by FROM withdrawals WHERE id = ?').get(id) as { claimed_by: number | null };
    const takeOver = before.claimed_by !== null && before.claimed_by !== me(req);
    // The first admin may have sent the money and lost the connection. Only the bank knows.
    if (takeOver && !z.object({ checkedBank: z.boolean().default(false) }).parse(req.body ?? {}).checkedBank) {
      throw new HttpError(409, 'Another admin is paying this one. Check with them and with the bank first.');
    }
    const { changes } = db
      .prepare("UPDATE withdrawals SET claimed_by = ?1, claimed_at = ?2 WHERE id = ?3 AND status = 'pending' AND (claimed_by IS NULL OR claimed_by = ?1 OR claimed_at < ?4)")
      .run(me(req), Date.now(), id, Date.now() - CLAIM_MS);
    if (!changes) throw new HttpError(409, 'Another admin is paying this one.');
    record(me(req), takeOver ? 'payout:take_over' : 'payout:claim', id, w.user_id);
    res.json({ ok: true });
  });

  /** Not paid after all: others can take it. */
  r.delete('/withdrawals/:id/claim', (req, res) => {
    const { changes } = db.prepare("UPDATE withdrawals SET claimed_by = NULL, claimed_at = NULL WHERE id = ? AND status = 'pending' AND claimed_by = ?").run(Number(req.params.id), me(req));
    if (changes) record(me(req), 'payout:let_go', Number(req.params.id));
    res.json({ ok: true });
  });

  /** Paid (with the bank's reference), or returned to the person's balance (with the reason). */
  r.post('/withdrawals/:id', (req, res) => {
    const { status, note } = z.object({ status: z.enum(['paid', 'returned']), note: z.string().trim().min(3, 'Add the payment reference or the reason.').max(80) }).parse(req.body);
    tx(db, () => {
      const w = db.prepare("SELECT * FROM withdrawals WHERE id = ? AND status = 'pending'").get(Number(req.params.id)) as WithdrawalRow | undefined;
      if (!w?.user_id) throw new HttpError(404, 'This withdrawal is settled already.');
      if (w.user_id === me(req)) throw new HttpError(403, 'Someone else has to settle your own withdrawal.');
      if (w.claimed_by !== me(req)) throw new HttpError(409, w.claimed_by ? 'Another admin is paying this one.' : 'Press “I will pay this” first.');
      if (status === 'paid' && db.prepare("SELECT 1 FROM withdrawals WHERE status = 'paid' AND note = ? COLLATE NOCASE").get(note)) {
        throw new HttpError(409, 'That payment reference was used for another withdrawal. Check it with the bank.');
      }
      // The full account number isn't needed any more, so it isn't kept.
      db.prepare("UPDATE withdrawals SET status = ?, note = ?, destination = ?, settled_by = ?, settled_at = datetime('now') WHERE id = ?").run(
        status,
        note,
        JSON.stringify(masked(JSON.parse(w.destination) as Destination)),
        me(req),
        w.id,
      );
      record(me(req), `payout:${status}`, w.id, w.user_id);
      if (status === 'returned') addEntry(db, { userId: w.user_id, kind: 'returned', amount: w.amount, note, ref: `returned:${w.id}` });
      tellWallet(db, w.user_id, status === 'paid' ? 'withdrawal_paid' : 'withdrawal_returned');
    });
    res.json({ ok: true });
  });
  return r;
}
