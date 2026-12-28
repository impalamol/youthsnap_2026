import { copyFileSync, mkdirSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { CONTEST_KINDS, liveContest, startContest } from '../contests.ts';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, me, requireAdmin } from '../lib.ts';
import { TARGETS, TARGET_TYPES, type Evidence, type TargetType } from '../evidence.ts';
import { isUsed } from '../old-files.ts';
import { authorView, type UserRow } from '../views.ts';

/** Reports, removing content, suspending accounts and reading feedback. For YouthSnap's own team. */
export function adminRoutes(db: DB, uploadDir: string, beta = false) {
  const r = Router();
  r.use(requireAdmin(db));

  const author = (id: number | null) => (id === null ? undefined : (db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow | undefined));
  /** Reports about the same thing belong together. Harm to a child comes first, however few people reported it. */
  const URGENT = "MAX(reason LIKE '%child%')";

  const versions = db.prepare("SELECT evidence FROM reports WHERE status = 'open' AND target_type = ? AND target_id = ? AND gone = ? AND evidence IS NOT NULL GROUP BY evidence ORDER BY MAX(id) DESC");
  r.get('/reports', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT target_type type, target_id id, gone, COUNT(DISTINCT COALESCE(reporter_id, -id)) people, MAX(created_at) latest, MAX(author_id) author_id, MAX(id) up_to, ${URGENT} urgent,
           json_group_array(DISTINCT reason) reasons
         FROM reports WHERE status = 'open' GROUP BY target_type, target_id, gone ORDER BY urgent DESC, people DESC, latest DESC LIMIT 100`,
      )
      .all() as { type: TargetType; id: number; gone: number; people: number; latest: string; author_id: number | null; up_to: number; urgent: number; reasons: string }[];
    const { n } = db.prepare("SELECT COUNT(*) n FROM (SELECT 1 FROM reports WHERE status = 'open' GROUP BY target_type, target_id, gone)").get() as { n: number };
    res.json({
      total: n,
      reports: rows.map((x) => {
        const by = author(x.author_id);
        return {
          type: x.type,
          id: x.id,
          gone: x.gone,
          people: x.people,
          latest: x.latest,
          /** Sent back with the decision: it only counts for what the admin has seen. */
          upTo: x.up_to,
          urgent: !!x.urgent,
          reasons: (JSON.parse(x.reasons) as string[]).slice(0, 10),
          author: by ? authorView(by) : null,
          /** How it looked when it was reported. More than one if it was changed in between, the latest first. */
          evidence: (versions.all(x.type, x.id, x.gone) as { evidence: string }[]).map((v) => JSON.parse(v.evidence) as Evidence),
        };
      }),
    });
  });

  r.post('/reports/resolve', (req, res) => {
    const input = z
      .object({
        type: z.enum(TARGET_TYPES),
        id: z.number().int(),
        /** From the list: which of several things that had this number. */
        gone: z.number().int().default(0),
        upTo: z.number().int(),
        action: z.enum(['dismiss', 'remove', 'suspend']),
        /** For suspend; 0 is for good. */
        days: z.union([z.literal(7), z.literal(30), z.literal(0)]).default(7),
      })
      .parse(req.body);
    const open = db.prepare("SELECT MAX(author_id) author_id, MAX(id) up_to FROM reports WHERE status = 'open' AND target_type = ? AND target_id = ? AND gone = ?").get(input.type, input.id, input.gone) as { author_id: number | null; up_to: number | null };
    if (open.up_to !== input.upTo) throw new HttpError(409, 'This changed since you opened the list. Look at it again.');
    const target = author(open.author_id);
    const remove = input.action !== 'dismiss' && input.type !== 'user' && !input.gone;
    if (input.action === 'remove' && input.type === 'user') throw new HttpError(400, 'An account can be suspended, not removed.');
    if (input.action === 'remove' && input.gone) throw new HttpError(404, 'It is already gone. Dismiss the report or suspend the account.');
    if (input.action !== 'dismiss' && !target) throw new HttpError(404, 'The account is already gone. Dismiss the report.');
    if (input.action === 'suspend' && target!.is_admin) throw new HttpError(400, 'An admin account can’t be suspended.');

    const files: string[] = [];
    tx(db, () => {
      const { table } = TARGETS[input.type];
      const row = remove ? (db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(input.id) as Record<string, unknown>) : null;
      const photosQuery = { post: 'SELECT url FROM post_photos WHERE post_id = ?', contest_entry: 'SELECT url FROM contest_photos WHERE entry_id = ?' }[input.type as string];
      const photos = remove && photosQuery ? (db.prepare(photosQuery).all(input.id) as { url: string }[]) : [];
      db.prepare('INSERT INTO moderation_log (admin_id, action, target_type, target_id, author_id, snapshot) VALUES (?, ?, ?, ?, ?, ?)').run(
        me(req),
        input.action === 'suspend' ? `suspend:${input.days || 'forever'}` : input.action,
        input.type,
        input.id,
        target?.id ?? null,
        JSON.stringify(row ? { ...row, photos: photos.map((p) => p.url) } : {}),
      );
      // Before deleting: that marks the reports as gone.
      db.prepare("UPDATE reports SET status = ? WHERE status = 'open' AND target_type = ? AND target_id = ? AND gone = ?").run(input.action, input.type, input.id, input.gone);
      if (remove) {
        files.push(...photos.map((p) => p.url), ...(row!.media_url ? [String(row!.media_url)] : []));
        // The empty row of a message stays, see messages.ts.
        if (input.type === 'message') db.prepare("UPDATE messages SET kind = 'unsent', body = '', media_url = NULL, post_id = NULL, duration_ms = NULL, reply_to = NULL WHERE id = ?").run(input.id);
        else db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(input.id);
        db.prepare("INSERT INTO notifications (user_id, actor_id, type) VALUES (?1, ?1, 'content_removed')").run(target!.id);
      }
      if (input.action === 'suspend') {
        db.prepare("UPDATE users SET suspended_until = CASE WHEN ?1 = 0 THEN '9999-12-31 00:00:00' ELSE datetime('now', '+' || ?1 || ' days') END WHERE id = ?2").run(input.days, target!.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target!.id);
      }
    });
    // Out of the public folder, but kept: the law can ask for removed content later.
    for (const url of new Set(files)) {
      if (!UPLOAD_PATH.test(url)) continue;
      try {
        mkdirSync(`${uploadDir}-removed`, { recursive: true });
        // The same photo can still be somebody's profile picture.
        (isUsed(db, url) ? copyFileSync : renameSync)(join(uploadDir, basename(url)), join(`${uploadDir}-removed`, basename(url)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not move a removed file:', err);
      }
    }
    res.json({ ok: true });
  });

  /** Accounts that can't log in now, and a way back for them. */
  r.get('/suspended', (_req, res) => {
    const users = db.prepare("SELECT * FROM users WHERE suspended_until > datetime('now') ORDER BY suspended_until LIMIT 200").all() as unknown as (UserRow & { suspended_until: string })[];
    res.json({ users: users.map((u) => ({ user: authorView(u), until: u.suspended_until })) });
  });

  r.delete('/suspended/:snapname', (req, res) => {
    const user = db.prepare('SELECT id FROM users WHERE snapname = ?').get(req.params.snapname) as { id: number } | undefined;
    if (!user) throw new HttpError(404, 'User not found.');
    db.prepare('UPDATE users SET suspended_until = NULL WHERE id = ?').run(user.id);
    db.prepare("INSERT INTO moderation_log (admin_id, action, target_type, target_id, author_id) VALUES (?, 'unsuspend', 'user', ?, ?)").run(me(req), user.id, user.id);
    res.status(204).end();
  });

  const NO_PRIZES = 'No prizes during the first test.';
  const extras = {
    task: z.string().trim().min(5, 'Write a task.').max(200).optional(),
    prize: z.string().trim().max(120).optional(),
    sponsor: z.string().trim().max(80).optional(),
  };
  /** Starts Miss / Mr. Nation or World now, outside the calendar. Everyone is told. */
  r.post('/contests', (req, res) => {
    const { kind, days, ...rest } = z.object({ kind: z.enum(CONTEST_KINDS), days: z.number().int().min(1).max(14).default(7), ...extras }).parse(req.body);
    if (beta && (rest.prize || rest.sponsor)) throw new HttpError(403, NO_PRIZES);
    if (liveContest(db, kind)) throw new HttpError(409, 'This contest is running already.');
    const now = Date.now();
    res.status(201).json({ id: startContest(db, kind, now, now + days * 24 * 60 * 60_000, rest) });
  });

  /** The task, the prize and who gives it. An empty text takes the prize or the sponsor away. */
  r.patch('/contests/:id', (req, res) => {
    const { task, prize, sponsor } = z.object(extras).parse(req.body);
    if (beta && (prize || sponsor)) throw new HttpError(403, NO_PRIZES);
    const { changes } = db
      .prepare('UPDATE contests SET task = COALESCE(?1, task), prize = NULLIF(COALESCE(?2, prize), \'\'), sponsor = NULLIF(COALESCE(?3, sponsor), \'\') WHERE id = ?4')
      .run(task ?? null, prize ?? null, sponsor ?? null, Number(req.params.id));
    if (!changes) throw new HttpError(404, 'Contest not found.');
    res.json({ ok: true });
  });

  r.get('/feedback', (_req, res) => {
    const rows = db
      .prepare("SELECT f.id feedback_id, f.message, f.device, f.created_at sent_at, u.* FROM feedback f JOIN users u ON u.id = f.user_id WHERE f.status = 'open' ORDER BY f.id DESC LIMIT 100")
      .all() as unknown as (UserRow & { feedback_id: number; message: string; device: string; sent_at: string })[];
    res.json({ feedback: rows.map((x) => ({ id: x.feedback_id, message: x.message, device: x.device, createdAt: x.sent_at, author: authorView(x) })) });
  });

  r.post('/feedback/:id/done', (req, res) => {
    db.prepare("UPDATE feedback SET status = 'done' WHERE id = ?").run(Number(req.params.id));
    res.json({ ok: true });
  });
  return r;
}
