import { randomBytes } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, ageGroupOf, me, notify, requireAuth, type AgeGroup } from '../lib.ts';
import { removeHiddenDetails } from '../media-privacy.ts';
import { TARGET_TYPES, takeEvidence } from '../evidence.ts';
import { noteUpload } from '../old-files.ts';
import { authorView, checkAgeGroup, viewerAgeGroup, type UserRow } from '../views.ts';
import { messagingBlockReason } from './messages.ts';
import { fireReminders } from './reminders.ts';

export const DISCUSSION_CATEGORIES = ['Open Discussion', 'Age Group', 'Community', 'Gender', 'Country', 'Region'] as const;

interface DiscussionRow {
  id: number;
  author_id: number;
  kind: 'general' | 'debate';
  topic: string;
  description: string;
  category: string;
  category_detail: string;
  age_group: AgeGroup | 'all';
  visibility: 'public' | 'followers';
  ended_at: string | null;
  created_at: string;
}

const AUTHOR_COLUMNS = 'u.snapname, u.first_name, u.last_name, u.nickname, u.native_name, u.avatar_url, u.activity_status, u.star_rank';

/**
 * Public discussions, or followers-only ones where the viewer follows the author or was invited.
 * Always inside the discussion's age group, and never across a block. Binds the viewer id as ?1 and
 * their age group as ?2.
 */
const CAN_SEE_DISCUSSION = `(d.author_id = ?1 OR (
  d.age_group IN ('all', ?2)
  AND (d.visibility = 'public'
    OR d.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
    OR d.id IN (SELECT discussion_id FROM discussion_invites WHERE user_id = ?1))
  AND d.author_id NOT IN (
    SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)))`;

const MAX_INVITES = 50;
const inviteSchema = z.array(z.string().max(30)).max(MAX_INVITES, `You can invite up to ${MAX_INVITES} people at once.`);

export function discussionRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const view = (d: DiscussionRow & UserRow, viewerId: number) => {
    const stats = db
      .prepare(
        `SELECT COUNT(*) replies, COALESCE(SUM(stance = 'with'), 0) withCount, COALESCE(SUM(stance = 'against'), 0) againstCount
         FROM discussion_replies WHERE discussion_id = ?`,
      )
      .get(d.id) as { replies: number; withCount: number; againstCount: number };
    return {
      id: d.id,
      kind: d.kind,
      topic: d.topic,
      description: d.description,
      category: d.category,
      categoryDetail: d.category_detail,
      ageGroup: d.age_group,
      invited: (db.prepare('SELECT COUNT(*) n FROM discussion_invites WHERE discussion_id = ?').get(d.id) as { n: number }).n,
      visibility: d.visibility,
      ended: !!d.ended_at,
      createdAt: d.created_at,
      author: authorView(d),
      isAuthor: d.author_id === viewerId,
      ...stats,
    };
  };

  const getRow = (req: Request, id = Number(req.params.id)) => {
    const row = db
      .prepare(`SELECT d.*, ${AUTHOR_COLUMNS} FROM discussions d JOIN users u ON u.id = d.author_id WHERE d.id = ?3 AND ${CAN_SEE_DISCUSSION}`)
      .get(me(req), viewerAgeGroup(db, me(req)), id) as (DiscussionRow & UserRow) | undefined;
    if (!row) throw new HttpError(404, 'Discussion not found.');
    return row;
  };

  /** Invites reach people directly, so they follow the messaging rules (blocks, teen safety). */
  const invite = (discussion: { id: number; age_group: string }, authorId: number, snapnames: string[]) => {
    const author = db.prepare('SELECT * FROM users WHERE id = ?').get(authorId) as unknown as UserRow;
    for (const snapname of new Set(snapnames)) {
      const user = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(snapname) as UserRow | undefined;
      if (!user || user.id === authorId || messagingBlockReason(db, author, user) !== null) throw new HttpError(400, `You can't invite @${snapname}.`);
      if (discussion.age_group !== 'all' && ageGroupOf(user.dob) !== discussion.age_group) {
        throw new HttpError(400, `@${snapname} is outside this discussion's age group.`);
      }
      const { changes } = db.prepare('INSERT OR IGNORE INTO discussion_invites (discussion_id, user_id) VALUES (?, ?)').run(discussion.id, user.id);
      if (changes) notify(db, user.id, authorId, 'discussion_invite', discussion.id);
    }
  };

  r.get('/', (req, res) => {
    const kind = req.query.kind === 'general' || req.query.kind === 'debate' ? req.query.kind : null;
    const rows = db
      .prepare(
        `SELECT d.*, ${AUTHOR_COLUMNS} FROM discussions d JOIN users u ON u.id = d.author_id
         WHERE ${CAN_SEE_DISCUSSION} AND (?3 IS NULL OR d.kind = ?3) ORDER BY d.id DESC LIMIT 50`,
      )
      .all(me(req), viewerAgeGroup(db, me(req)), kind) as unknown as (DiscussionRow & UserRow)[];
    res.json({ discussions: rows.map((d) => view(d, me(req))), categories: DISCUSSION_CATEGORIES });
  });

  r.post('/', (req, res) => {
    const input = z
      .object({
        kind: z.enum(['general', 'debate']),
        topic: z.string().trim().min(5).max(150),
        description: z.string().trim().max(2000).default(''),
        category: z.enum(DISCUSSION_CATEGORIES).default('Open Discussion'),
        /** What the category is about, e.g. "Maharashtra" for Region. */
        categoryDetail: z.string().trim().max(40).default(''),
        ageGroup: z.enum(['all', '13-17', '18-25', '26+']).default('all'),
        visibility: z.enum(['public', 'followers']).default('public'),
        invite: inviteSchema.default([]),
      })
      .parse(req.body);
    checkAgeGroup(db, me(req), input.ageGroup);
    const id = tx(db, () => {
      const { lastInsertRowid } = db
        .prepare(
          'INSERT INTO discussions (author_id, kind, topic, description, category, category_detail, age_group, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(me(req), input.kind, input.topic, input.description, input.category, input.categoryDetail, input.ageGroup, input.visibility);
      invite({ id: Number(lastInsertRowid), age_group: input.ageGroup }, me(req), input.invite);
      return Number(lastInsertRowid);
    });
    res.status(201).json({ discussion: view(getRow(req, id), me(req)) });
  });

  r.post('/:id/invites', (req, res) => {
    const d = getRow(req);
    if (d.author_id !== me(req)) throw new HttpError(403, 'Only the creator can invite people.');
    if (d.ended_at) throw new HttpError(400, 'This discussion has ended.');
    const { invite: people } = z.object({ invite: inviteSchema.min(1, 'Choose who to invite.') }).parse(req.body);
    tx(db, () => invite(d, me(req), people));
    res.json({ discussion: view(d, me(req)) });
  });

  r.get('/:id', (req, res) => {
    const d = getRow(req);
    const replies = db
      .prepare(
        `SELECT dr.*, ${AUTHOR_COLUMNS},
           (SELECT COUNT(*) FROM reply_votes v WHERE v.reply_id = dr.id) votes,
           EXISTS (SELECT 1 FROM reply_votes v WHERE v.reply_id = dr.id AND v.user_id = ?2) voted
         FROM discussion_replies dr JOIN users u ON u.id = dr.author_id
         WHERE dr.discussion_id = ?1
           AND dr.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?2 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?2)
         ORDER BY dr.id`,
      )
      .all(d.id, me(req)) as unknown as (UserRow & { id: number; stance: string | null; body: string; created_at: string; votes: number; voted: number })[];
    res.json({
      discussion: view(d, me(req)),
      replies: replies.map((x) => ({
        id: x.id,
        stance: x.stance,
        body: x.body,
        createdAt: x.created_at,
        votes: x.votes,
        voted: !!x.voted,
        author: authorView(x),
      })),
    });
  });

  r.post('/:id/replies', (req, res) => {
    const d = getRow(req);
    if (d.ended_at) throw new HttpError(400, 'This discussion has ended.');
    const input = z
      .object({ body: z.string().trim().min(1).max(2000), stance: z.enum(['with', 'against']).optional() })
      .parse(req.body);
    if (d.kind === 'debate' && !input.stance) throw new HttpError(400, 'Pick a side: with or against the topic.');
    const { lastInsertRowid } = db
      .prepare('INSERT INTO discussion_replies (discussion_id, author_id, stance, body) VALUES (?, ?, ?, ?)')
      .run(d.id, me(req), d.kind === 'debate' ? input.stance! : null, input.body);
    notify(db, d.author_id, me(req), 'discussion_reply', d.id);
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  r.post('/:id/replies/:replyId/vote', (req, res) => {
    const d = getRow(req);
    const replyId = Number(req.params.replyId);
    if (!db.prepare('SELECT 1 FROM discussion_replies WHERE id = ? AND discussion_id = ?').get(replyId, d.id)) {
      throw new HttpError(404, 'Reply not found.');
    }
    const { changes } = db.prepare('INSERT OR IGNORE INTO reply_votes (reply_id, user_id) VALUES (?, ?)').run(replyId, me(req));
    if (!changes) db.prepare('DELETE FROM reply_votes WHERE reply_id = ? AND user_id = ?').run(replyId, me(req));
    res.json({ voted: !!changes });
  });

  r.post('/:id/end', (req, res) => {
    const d = getRow(req);
    if (d.author_id !== me(req)) throw new HttpError(403, 'Only the creator can end a discussion.');
    db.prepare("UPDATE discussions SET ended_at = datetime('now') WHERE id = ?").run(d.id);
    res.json({ ended: true });
  });

  return r;
}

export function notificationRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  r.get('/', (req, res) => {
    fireReminders(db, me(req));
    const rows = db
      .prepare(
        `SELECT n.*, ${AUTHOR_COLUMNS},
           CASE WHEN n.type IN ('meeting', 'reminder') THEN (SELECT title FROM reminders WHERE id = n.entity_id) END detail
         FROM notifications n JOIN users u ON u.id = n.actor_id
         WHERE n.user_id = ?1 AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1) ORDER BY n.id DESC LIMIT 50`,
      )
      .all(me(req)) as unknown as (UserRow & { id: number; type: string; entity_id: number | null; read: number; created_at: string; detail: string | null })[];
    const { n } = db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id = ?1 AND read = 0 AND actor_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)`).get(me(req)) as { n: number };
    res.json({
      unread: n,
      notifications: rows.map((x) => ({
        id: x.id,
        type: x.type,
        entityId: x.entity_id,
        read: !!x.read,
        createdAt: x.created_at,
        detail: x.detail, // a reminder's title
        actor: authorView(x),
      })),
    });
  });

  r.post('/read', (req, res) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(me(req));
    res.status(204).end();
  });

  return r;
}

export function reportRoutes(db: DB, uploadDir: string) {
  const r = Router();
  r.use(requireAuth);
  r.post('/', (req, res) => {
    const input = z
      .object({
        targetType: z.enum(TARGET_TYPES),
        targetId: z.number().int(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);
    // Private words can only be reported by someone who got them.
    const received = {
      message: 'SELECT 1 FROM messages m JOIN conversation_members c ON c.conversation_id = m.conversation_id AND c.user_id = ?1 WHERE m.id = ?2 AND m.sender_id != ?1',
      story_reply: 'SELECT 1 FROM story_comments c JOIN stories s ON s.id = c.story_id AND s.author_id = ?1 WHERE c.id = ?2',
    }[input.targetType as string];
    if (received && !db.prepare(received).get(me(req), input.targetId)) throw new HttpError(404, 'This message is gone.');
    const kept = takeEvidence(db, uploadDir, input.targetType, input.targetId);
    if (!kept) throw new HttpError(404, 'This is gone already.');
    // Reporting the same thing again adds nothing, unless it was changed in between.
    if (!db.prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND reason = ? AND evidence = ? AND status = 'open' AND gone = 0").get(me(req), input.targetType, input.targetId, input.reason, JSON.stringify(kept.evidence))) {
      db.prepare('INSERT INTO reports (reporter_id, target_type, target_id, reason, author_id, evidence) VALUES (?, ?, ?, ?, ?, ?)').run(
        me(req),
        input.targetType,
        input.targetId,
        input.reason,
        kept.authorId,
        JSON.stringify(kept.evidence),
      );
    }
    res.status(201).json({ ok: true });
  });
  return r;
}

/** Bug reports and ideas from the Help page. */
export function feedbackRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);
  r.post('/', (req, res) => {
    const input = z
      .object({
        message: z.string().trim().min(10, 'Tell us a little more, so we can help.').max(2000),
        device: z.string().trim().max(200).default(''),
      })
      .parse(req.body);
    db.prepare('INSERT INTO feedback (user_id, message, device) VALUES (?, ?, ?)').run(me(req), input.message, input.device);
    res.status(201).json({ ok: true });
  });
  return r;
}

const MEDIA_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/3gpp': '.3gp', // some Android cameras
  // Voice messages. The extensions must match VOICE_PATH in lib.ts.
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/webm': '.weba',
};

/** Local-disk uploads for development. Swap for S3 / Cloudflare R2 with signed URLs in production. */
export function uploadRoutes(db: DB, uploadDir: string) {
  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (_req, file, cb) =>
        cb(null, `${randomBytes(12).toString('hex')}${MEDIA_TYPES[file.mimetype] ?? extname(file.originalname)}`),
    }),
    limits: { fileSize: 100 * 1024 * 1024 }, // a 60 s phone video can exceed 50 MB
    fileFilter: (_req, file, cb) => cb(null, file.mimetype in MEDIA_TYPES),
  });

  const r = Router();
  r.use(requireAuth);
  r.post('/', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Upload a JPG, PNG, GIF, WebP, MP4, MOV, WebM, 3GP or M4A file.');
    try {
      await removeHiddenDetails(req.file.path);
    } catch (e) {
      console.error('Could not clean an upload:', e);
      await unlink(req.file.path).catch(() => {});
      throw new HttpError(400, 'That file looks damaged. Try another one.');
    }
    noteUpload(db, `/uploads/${req.file.filename}`, me(req));
    res.status(201).json({ url: `/uploads/${req.file.filename}`, type: req.file.mimetype });
  });
  return r;
}
