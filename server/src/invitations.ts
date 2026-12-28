import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { tx, type DB } from './db.ts';
import { HttpError, me, requireAdmin } from './lib.ts';
import type { SendMail } from './mail.ts';

/*
 * The first test: a small group of adults, each with an invitation of their own. No withdrawals and no prizes yet.
 * Switched off with BETA=off, see index.ts.
 */
export const BETA_MIN_AGE = 18;
export const BETA_PLACES = 50;
const VALID = "'+7 days'";
/** Without letters and digits that look alike. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface InvitationRow {
  id: number;
  code: string;
  name: string;
  expires_at: string;
  used_by: number | null;
  used_at: string | null;
  /** Where it was emailed. Forgotten once the person has joined. */
  email: string | null;
}

const newCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
/** People type it with spaces, dashes and small letters. */
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const shown = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

const inviteText = (i: InvitationRow) =>
  `Hi ${i.name}!\n\nYou are invited to try YouthSnap before everyone else.\n\nYour invitation code: ${shown(i.code)}\n\nInstall the app, tap "Create new account" and enter the code. It works once, for 7 days. You must be 18 or older.`;

export function watchInvitations(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS invitations (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at  TEXT NOT NULL,
    used_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_at     TEXT
  )`);
  if (!(db.prepare('PRAGMA table_info(invitations)').all() as { name: string }[]).some((c) => c.name === 'email')) db.exec('ALTER TABLE invitations ADD COLUMN email TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS invitations_used_by ON invitations(used_by)');
  if (!(db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).some((c) => c.name === 'invitation_id')) {
    db.exec('ALTER TABLE users ADD COLUMN invitation_id INTEGER REFERENCES invitations(id) ON DELETE SET NULL');
    db.exec('CREATE INDEX users_invitation ON users(invitation_id) WHERE invitation_id IS NOT NULL');
  }
}

/** Expired ones don't take a place. */
function checkPlaces(db: DB) {
  const { n } = db.prepare("SELECT COUNT(*) n FROM invitations WHERE used_at IS NOT NULL OR expires_at > datetime('now')").get() as { n: number };
  if (n >= BETA_PLACES) throw new HttpError(409, `All ${BETA_PLACES} places are taken. Take back an open invitation first.`);
}

export function createInvitation(db: DB, name: string, adminId: number | null, email: string | null = null) {
  const code = newCode();
  const id = tx(db, () => {
    checkPlaces(db);
    return db.prepare(`INSERT INTO invitations (code, name, created_by, email, expires_at) VALUES (?, ?, ?, ?, datetime('now', ${VALID}))`).run(code, name, adminId, email).lastInsertRowid;
  });
  return { id: Number(id), code };
}

/** An invitation somebody can still sign up with, or an answer that says what is wrong. */
export function openInvitation(db: DB, code: string): InvitationRow {
  const row = db.prepare("SELECT *, expires_at <= datetime('now') late FROM invitations WHERE code = ?").get(plain(code)) as (InvitationRow & { late: number }) | undefined;
  if (!row) throw new HttpError(403, 'We don’t know this invitation code. Check it, or ask for a new one.');
  if (row.used_at) throw new HttpError(403, 'This invitation was used already. Each one is for one person.');
  if (row.late) throw new HttpError(403, 'This invitation has expired. Ask for a new one.');
  return row;
}

/** The code from the email was right: the invitation is used up now. Two people with the same one: the first gets in. */
export function useInvitation(db: DB, userId: number) {
  const { changes } = db
    .prepare("UPDATE invitations SET used_by = ?1, used_at = datetime('now'), email = NULL WHERE id = (SELECT invitation_id FROM users WHERE id = ?1) AND used_at IS NULL")
    .run(userId);
  if (!changes) throw new HttpError(403, 'Your invitation is no longer valid. Ask for a new one and sign up again.');
}

/** For YouthSnap's own team. */
export function invitationAdminRoutes(db: DB, sendMail: SendMail | null): Router {
  const r = Router();
  r.use(requireAdmin(db));

  /** Emails it when we have an address. The app says so when that didn't work: then it can still be copied. */
  const emailIt = async (id: number) => {
    const i = db.prepare('SELECT * FROM invitations WHERE id = ?').get(id) as unknown as InvitationRow;
    if (!sendMail || !i.email) return { emailed: false };
    try {
      await sendMail(i.email, 'You are invited to YouthSnap', inviteText(i));
      return { emailed: true };
    } catch (err) {
      console.error(`An invitation could not be emailed: ${(err as Error).message}`);
      throw new HttpError(502, 'The invitation is made, but the email could not be sent. Use Copy and send it yourself.');
    }
  };

  r.get('/', (_req, res) => {
    const rows = db
      .prepare("SELECT i.*, i.expires_at <= datetime('now') late, u.snapname FROM invitations i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.id DESC LIMIT 500")
      .all() as unknown as (InvitationRow & { late: number; snapname: string | null })[];
    const count = (sql: string) => (db.prepare(`SELECT COUNT(*) n FROM invitations i WHERE i.used_by IS NOT NULL AND EXISTS (${sql})`).get() as { n: number }).n;
    const iso = (time: string) => `${time.replace(' ', 'T')}Z`;
    res.json({
      canEmail: !!sendMail,
      places: BETA_PLACES,
      joined: rows.filter((i) => i.used_at).length,
      activeToday: count(`SELECT 1 FROM sessions s WHERE s.user_id = i.used_by AND s.last_used_at > ${Date.now() - 24 * 60 * 60_000}`),
      posted: count('SELECT 1 FROM posts p WHERE p.author_id = i.used_by'),
      feedback: count('SELECT 1 FROM feedback f WHERE f.user_id = i.used_by'),
      invitations: rows.map((i) => ({
        id: i.id,
        name: i.name,
        email: i.email,
        code: shown(i.code),
        state: i.used_at ? 'joined' : i.late ? 'expired' : 'open',
        expiresAt: iso(i.expires_at),
        snapname: i.snapname,
      })),
    });
  });

  r.post('/', async (req, res) => {
    const { name, email } = z
      .object({
        name: z.string().trim().min(1, 'Who is it for?').max(60),
        email: z.union([z.literal('').transform(() => null), z.email('Enter a valid email address.')]).nullable().default(null),
      })
      .parse(req.body);
    const { id } = createInvitation(db, name, me(req), email);
    res.status(201).json({ id, ...(await emailIt(id)) });
  });

  /** Seven more days, with a new code: the old one may have been passed on. */
  r.post('/:id/renew', async (req, res) => {
    tx(db, () => {
      const row = db.prepare("SELECT expires_at <= datetime('now') late FROM invitations WHERE id = ? AND used_at IS NULL").get(Number(req.params.id)) as { late: number } | undefined;
      if (!row) throw new HttpError(404, 'This invitation was used already.');
      if (row.late) checkPlaces(db);
      // Whoever signed up with the old code and didn't finish needs the new one.
      db.prepare('UPDATE users SET invitation_id = NULL WHERE invitation_id = ? AND verified = 0').run(Number(req.params.id));
      db.prepare(`UPDATE invitations SET code = ?, expires_at = datetime('now', ${VALID}) WHERE id = ?`).run(newCode(), Number(req.params.id));
    });
    res.json({ ok: true, ...(await emailIt(Number(req.params.id))) });
  });

  r.delete('/:id', (req, res) => {
    const { changes } = db.prepare('DELETE FROM invitations WHERE id = ? AND used_at IS NULL').run(Number(req.params.id));
    if (!changes) throw new HttpError(404, 'This invitation was used already.');
    res.status(204).end();
  });
  return r;
}
