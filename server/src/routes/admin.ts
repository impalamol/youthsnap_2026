import { mkdirSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { CONTEST_KINDS, liveContest, startContest } from '../contests.ts';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, me, requireAdmin } from '../lib.ts';
import { authorView, type UserRow } from '../views.ts';

/** How to find what was reported: its table, its text and its media. */
const TARGETS = {
  post: { table: 'posts', text: "TRIM(COALESCE(x.title, '') || ' ' || x.body)", media: 'x.media_url' },
  comment: { table: 'comments', text: 'x.body', media: 'NULL' },
  discussion: { table: 'discussions', text: "x.topic || ' ' || x.description", media: 'NULL' },
  discussion_reply: { table: 'discussion_replies', text: 'x.body', media: 'NULL' },
  story: { table: 'stories', text: 'x.caption', media: 'x.media_url' },
  challenge: { table: 'challenges', text: "x.title || ' ' || x.description", media: 'x.media_url' },
  contest_entry: { table: 'contest_entries', text: "'Miss / Mr. contest entry'", media: 'COALESCE((SELECT url FROM contest_photos WHERE entry_id = x.id ORDER BY id LIMIT 1), u.avatar_url)' },
  story_reply: { table: 'story_comments', text: 'x.body', media: 'NULL' },
  message: { table: 'messages', text: 'x.body', media: 'x.media_url' },
  user: { table: 'users', text: "COALESCE(x.bio, '')", media: 'x.avatar_url' },
} as const;
type TargetType = keyof typeof TARGETS;
const TARGET_TYPES = Object.keys(TARGETS) as [TargetType, ...TargetType[]];

/** Reports, removing content, suspending accounts and reading feedback. For YouthSnap's own team. */
export function adminRoutes(db: DB, uploadDir: string) {
  const r = Router();
  r.use(requireAdmin(db));

  const load = (type: TargetType, id: number) => {
    const { table, text, media } = TARGETS[type];
    const author = type === 'user' ? 'x.id' : type === 'message' ? 'x.sender_id' : 'x.author_id';
    return db
      .prepare(`SELECT ${text} target_text, ${media} target_media, u.* FROM ${table} x JOIN users u ON u.id = ${author} WHERE x.id = ?`)
      .get(id) as (UserRow & { target_text: string; target_media: string | null; suspended_until: string | null }) | undefined;
  };

  /** Open reports, one row per reported thing, the most reported first. */
  r.get('/reports', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT target_type type, target_id id, COUNT(DISTINCT reporter_id) people, MAX(created_at) latest, json_group_array(DISTINCT reason) reasons
         FROM reports WHERE status = 'open' GROUP BY target_type, target_id ORDER BY people DESC, latest DESC LIMIT 100`,
      )
      .all() as { type: TargetType; id: number; people: number; latest: string; reasons: string }[];
    res.json({
      reports: rows.map((x) => {
        const target = load(x.type, x.id);
        return {
          type: x.type,
          id: x.id,
          people: x.people,
          latest: x.latest,
          reasons: (JSON.parse(x.reasons) as string[]).slice(0, 10),
          // Null when the author already deleted it.
          target: target ? { text: target.target_text.slice(0, 500), mediaUrl: target.target_media, author: authorView(target) } : null,
        };
      }),
    });
  });

  r.post('/reports/resolve', (req, res) => {
    const input = z
      .object({
        type: z.enum(TARGET_TYPES),
        id: z.number().int(),
        action: z.enum(['dismiss', 'remove', 'suspend']),
        /** For suspend; 0 is for good. */
        days: z.union([z.literal(7), z.literal(30), z.literal(0)]).default(7),
      })
      .parse(req.body);
    const target = load(input.type, input.id);
    const remove = input.action !== 'dismiss' && input.type !== 'user';
    if (input.action === 'remove' && input.type === 'user') throw new HttpError(400, 'An account can be suspended, not removed.');
    if (input.action !== 'dismiss' && !target) throw new HttpError(404, 'It is already gone. Dismiss the report.');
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
      db.prepare("UPDATE reports SET status = ? WHERE status = 'open' AND target_type = ? AND target_id = ?").run(input.action, input.type, input.id);
    });
    // Out of the public folder, but kept: the law can ask for removed content later.
    for (const url of new Set(files)) {
      if (!UPLOAD_PATH.test(url)) continue;
      try {
        mkdirSync(`${uploadDir}-removed`, { recursive: true });
        renameSync(join(uploadDir, basename(url)), join(`${uploadDir}-removed`, basename(url)));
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

  const extras = {
    task: z.string().trim().min(5, 'Write a task.').max(200).optional(),
    prize: z.string().trim().max(120).optional(),
    sponsor: z.string().trim().max(80).optional(),
  };
  /** Starts Miss / Mr. Nation or World now, outside the calendar. Everyone is told. */
  r.post('/contests', (req, res) => {
    const { kind, days, ...rest } = z.object({ kind: z.enum(CONTEST_KINDS), days: z.number().int().min(1).max(14).default(7), ...extras }).parse(req.body);
    if (liveContest(db, kind)) throw new HttpError(409, 'This contest is running already.');
    const now = Date.now();
    res.status(201).json({ id: startContest(db, kind, now, now + days * 24 * 60 * 60_000, rest) });
  });

  /** The task, the prize and who gives it. An empty text takes the prize or the sponsor away. */
  r.patch('/contests/:id', (req, res) => {
    const { task, prize, sponsor } = z.object(extras).parse(req.body);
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
