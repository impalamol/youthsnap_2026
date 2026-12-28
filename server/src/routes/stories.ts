import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { UPLOAD_PATH, HttpError, isBlockedBetween, me, notify, requireAuth } from '../lib.ts';
import { messagingBlockReason } from './messages.ts';
import { authorView, canSeeAccount, type UserRow } from '../views.ts';

/** Spec: each photo shows for 10 seconds; a video story can be at most 45 seconds. */
export const STORY_PHOTO_MS = 10_000;
export const STORY_VIDEO_MAX_MS = 45_000;

interface StoryRow {
  id: number;
  author_id: number;
  media_url: string;
  media_type: 'image' | 'video';
  caption: string;
  duration_ms: number;
  allow_likes: number;
  allow_comments: number;
  created_at: string;
  expires_at: string;
  overlays: string;
}

const ACTIVE = "s.expires_at > datetime('now')";

/** Authors whose stories the viewer (?1) may see: themselves and anyone they follow, minus blocks. */
const VISIBLE_AUTHOR = `(s.author_id = ?1 OR (
  s.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
  AND s.author_id NOT IN (SELECT id FROM users WHERE suspended_until > datetime('now'))
  AND s.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)))`;

/**
 * Opening one story (viewer ?1): your own always, an active one from someone you follow, or one
 * kept in a highlight by an account whose profile you can see.
 */
const CAN_OPEN_STORY = `(s.author_id = ?1 OR (${ACTIVE} AND ${VISIBLE_AUTHOR}) OR (
  s.id IN (SELECT story_id FROM highlight_stories)
  AND s.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
  AND (s.author_id NOT IN (SELECT id FROM users WHERE is_private = 1)
    OR s.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1))))`;

const NOT_BLOCKED = 'u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)';
const MAX_HIGHLIGHTS = 50;

const highlightSchema = z.object({
  title: z.string().trim().min(1, 'Give the highlight a name.').max(30),
  storyIds: z.array(z.number().int()).min(1, 'Choose at least one story.').max(100),
});

/** Text or a sticker on a story. x and y (its centre) are fractions of a 9:16 frame. */
const overlaySchema = z.object({
  kind: z.enum(['text', 'sticker']),
  text: z.string().trim().min(1).max(100),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: z.number().min(0.5).max(3).default(1),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#FFFFFF'),
});

const createSchema = z
  .object({
    mediaUrl: z.string().max(500).regex(UPLOAD_PATH, 'Upload the photo or video first.'),
    mediaType: z.enum(['image', 'video']),
    clientKey: z.string().min(8).max(64).optional(),
    caption: z.string().trim().max(200).default(''),
    durationMs: z.number().int().positive().optional(),
    allowLikes: z.boolean().default(true),
    allowComments: z.boolean().default(true),
    overlays: z.array(overlaySchema).max(10, 'You can add up to 10 texts and stickers.').default([]),
  })
  .superRefine((s, ctx) => {
    if (s.mediaType === 'video' && !s.durationMs) {
      ctx.addIssue({ code: 'custom', message: 'The length of this video could not be read. Try another one.' });
    } else if (s.mediaType === 'video' && (!s.durationMs || s.durationMs > STORY_VIDEO_MAX_MS + 500)) {
      ctx.addIssue({ code: 'custom', message: 'Story videos can be at most 45 seconds.' });
    }
  });

export function storyRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const getStory = (req: Request) => {
    const row = db
      .prepare(`SELECT s.* FROM stories s WHERE s.id = ?2 AND ${CAN_OPEN_STORY}`)
      .get(me(req), Number(req.params.id)) as StoryRow | undefined;
    if (!row) throw new HttpError(404, 'This story is no longer available.');
    return row;
  };

  /** A reply reaches the author directly, so it follows the messaging rules (blocks, teen safety). */
  const canReply = (authorId: number, viewerId: number) => {
    const [viewer, author] = [viewerId, authorId].map((id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow);
    return messagingBlockReason(db, viewer, author) === null;
  };

  const storyView = (s: StoryRow, viewerId: number) => {
    const isAuthor = s.author_id === viewerId;
    const count = (sql: string) => (db.prepare(sql).get(s.id) as { n: number }).n;
    return {
      id: s.id,
      mediaUrl: s.media_url,
      mediaType: s.media_type,
      caption: s.caption,
      overlays: JSON.parse(s.overlays) as z.infer<typeof overlaySchema>[],
      durationMs: s.duration_ms,
      createdAt: s.created_at,
      expiresAt: s.expires_at,
      allowLikes: !!s.allow_likes,
      allowComments: !!s.allow_comments && (isAuthor || canReply(s.author_id, viewerId)),
      isAuthor,
      seen: isAuthor || !!db.prepare('SELECT 1 FROM story_views WHERE story_id = ? AND viewer_id = ?').get(s.id, viewerId),
      liked: !!db.prepare('SELECT 1 FROM story_likes WHERE story_id = ? AND user_id = ?').get(s.id, viewerId),
      // Like and view counts are only shown to the author.
      viewCount: isAuthor ? count('SELECT COUNT(*) n FROM story_views WHERE story_id = ?') : null,
      likeCount: isAuthor ? count('SELECT COUNT(*) n FROM story_likes WHERE story_id = ?') : null,
      replyCount: isAuthor ? count('SELECT COUNT(*) n FROM story_comments WHERE story_id = ?') : null,
    };
  };

  /** The story tray: you first (if you have stories), then people with unseen stories, newest first. */
  r.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT u.*, MAX(s.created_at) latest,
           SUM(NOT EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = ?1)) unseen
         FROM stories s JOIN users u ON u.id = s.author_id
         WHERE ${ACTIVE} AND ${VISIBLE_AUTHOR}
         GROUP BY u.id
         ORDER BY u.id = ?1 DESC, (unseen > 0 AND u.id != ?1) DESC, latest DESC`,
      )
      .all(me(req)) as unknown as (UserRow & { latest: string; unseen: number })[];
    res.json({
      tray: rows.map((u) => ({
        user: authorView(u),
        isMe: u.id === me(req),
        hasUnseen: u.id !== me(req) && u.unseen > 0,
        latestAt: u.latest,
      })),
    });
  });

  r.get('/user/:snapname', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE snapname = ?').get(String(req.params.snapname)) as UserRow | undefined;
    if (!user || isBlockedBetween(db, me(req), user.id)) throw new HttpError(404, 'User not found.');
    const stories = db
      .prepare(`SELECT s.* FROM stories s WHERE s.author_id = ?2 AND ${ACTIVE} AND ${VISIBLE_AUTHOR} ORDER BY s.id`)
      .all(me(req), user.id) as unknown as StoryRow[];
    res.json({ user: authorView(user), stories: stories.map((s) => storyView(s, me(req))) });
  });

  /** The signed-in user's stories, including expired ones, to choose highlights from. Paginate with ?before=<story id>. */
  r.get('/archive', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const stories = db
      .prepare('SELECT * FROM stories WHERE author_id = ? AND id < ? ORDER BY id DESC LIMIT 60')
      .all(me(req), before) as unknown as StoryRow[];
    res.json({ stories: stories.map((s) => storyView(s, me(req))) });
  });

  /** A highlight whose last story was deleted is gone too; nobody can see it to remove it by hand. */
  const dropEmptyHighlights = (authorId: number) =>
    db
      .prepare('DELETE FROM highlights WHERE author_id = ? AND NOT EXISTS (SELECT 1 FROM highlight_stories x WHERE x.highlight_id = highlights.id)')
      .run(authorId);

  const highlightStories = (highlightId: number) =>
    db
      .prepare('SELECT s.* FROM highlight_stories h JOIN stories s ON s.id = h.story_id WHERE h.highlight_id = ? ORDER BY s.id')
      .all(highlightId) as unknown as StoryRow[];

  const highlightView = (h: { id: number; title: string }) => {
    const stories = highlightStories(h.id);
    return { id: h.id, title: h.title, count: stories.length, coverUrl: stories.find((s) => s.media_type === 'image')?.media_url ?? null };
  };

  /** The account's highlights, or an empty list for a private account the viewer doesn't follow. */
  r.get('/highlights/user/:snapname', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE snapname = ?').get(String(req.params.snapname)) as UserRow | undefined;
    if (!user || isBlockedBetween(db, me(req), user.id)) throw new HttpError(404, 'User not found.');
    const rows = canSeeAccount(db, me(req), user)
      ? (db
          .prepare(
            `SELECT h.id, h.title FROM highlights h WHERE h.author_id = ?
               AND EXISTS (SELECT 1 FROM highlight_stories x WHERE x.highlight_id = h.id) ORDER BY h.id DESC`,
          )
          .all(user.id) as { id: number; title: string }[])
      : [];
    res.json({ highlights: rows.map(highlightView) });
  });

  r.get('/highlights/:highlightId', (req, res) => {
    const row = db
      .prepare('SELECT h.id highlight_id, h.title, u.* FROM highlights h JOIN users u ON u.id = h.author_id WHERE h.id = ?')
      .get(Number(req.params.highlightId)) as unknown as (UserRow & { highlight_id: number; title: string }) | undefined;
    if (!row || isBlockedBetween(db, me(req), row.id) || !canSeeAccount(db, me(req), row)) throw new HttpError(404, 'Highlight not found.');
    res.json({ title: row.title, user: authorView(row), stories: highlightStories(row.highlight_id).map((s) => storyView(s, me(req))) });
  });

  const ownHighlight = (req: Request) => {
    const id = Number(req.params.highlightId);
    if (!db.prepare('SELECT 1 FROM highlights WHERE id = ? AND author_id = ?').get(id, me(req))) throw new HttpError(404, 'Highlight not found.');
    return id;
  };

  /** Replaces the highlight's stories. Only the author's own stories count. */
  const setStories = (highlightId: number, authorId: number, storyIds: number[]) => {
    db.prepare('DELETE FROM highlight_stories WHERE highlight_id = ?').run(highlightId);
    const add = db.prepare(
      'INSERT OR IGNORE INTO highlight_stories (highlight_id, story_id) SELECT ?, id FROM stories WHERE id = ? AND author_id = ?',
    );
    let added = 0;
    for (const storyId of storyIds) added += Number(add.run(highlightId, storyId, authorId).changes);
    if (!added) throw new HttpError(400, 'Choose at least one of your stories.');
  };

  r.post('/highlights', (req, res) => {
    const input = highlightSchema.parse(req.body);
    dropEmptyHighlights(me(req));
    const { n } = db.prepare('SELECT COUNT(*) n FROM highlights WHERE author_id = ?').get(me(req)) as { n: number };
    if (n >= MAX_HIGHLIGHTS) throw new HttpError(400, `You can have up to ${MAX_HIGHLIGHTS} highlights.`);
    const id = tx(db, () => {
      const { lastInsertRowid } = db.prepare('INSERT INTO highlights (author_id, title) VALUES (?, ?)').run(me(req), input.title);
      setStories(Number(lastInsertRowid), me(req), input.storyIds);
      return Number(lastInsertRowid);
    });
    res.status(201).json({ highlight: highlightView({ id, title: input.title }) });
  });

  r.put('/highlights/:highlightId', (req, res) => {
    const id = ownHighlight(req);
    const input = highlightSchema.parse(req.body);
    tx(db, () => {
      db.prepare('UPDATE highlights SET title = ? WHERE id = ?').run(input.title, id);
      setStories(id, me(req), input.storyIds);
    });
    res.json({ highlight: highlightView({ id, title: input.title }) });
  });

  r.delete('/highlights/:highlightId', (req, res) => {
    db.prepare('DELETE FROM highlights WHERE id = ?').run(ownHighlight(req));
    res.status(204).end();
  });

  r.post('/', (req, res) => {
    const input = createSchema.parse(req.body);
    const sent = input.clientKey && (db.prepare('SELECT * FROM stories WHERE author_id = ? AND client_key = ?').get(me(req), input.clientKey) as unknown as StoryRow | undefined);
    if (sent) return void res.status(201).json({ story: storyView(sent, me(req)) });
    const duration = input.mediaType === 'image' ? STORY_PHOTO_MS : Math.min(input.durationMs!, STORY_VIDEO_MAX_MS);
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO stories (author_id, media_url, media_type, caption, duration_ms, allow_likes, allow_comments, overlays, client_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(me(req), input.mediaUrl, input.mediaType, input.caption, duration, input.allowLikes ? 1 : 0, input.allowComments ? 1 : 0, JSON.stringify(input.overlays), input.clientKey ?? null);
    const row = db.prepare('SELECT * FROM stories WHERE id = ?').get(lastInsertRowid) as unknown as StoryRow;
    res.status(201).json({ story: storyView(row, me(req)) });
  });

  r.delete('/:id', (req, res) => {
    const s = getStory(req);
    if (s.author_id !== me(req)) throw new HttpError(403, 'You can only delete your own stories.');
    tx(db, () => {
      db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
      dropEmptyHighlights(s.author_id);
    });
    res.status(204).end();
  });

  r.post('/:id/view', (req, res) => {
    const s = getStory(req);
    if (s.author_id !== me(req)) db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)').run(s.id, me(req));
    res.status(204).end();
  });

  r.put('/:id/like', (req, res) => {
    const s = getStory(req);
    if (!s.allow_likes) throw new HttpError(400, 'Likes are turned off for this story.');
    const { changes } = db.prepare('INSERT OR IGNORE INTO story_likes (story_id, user_id) VALUES (?, ?)').run(s.id, me(req));
    if (changes) notify(db, s.author_id, me(req), 'story_like', s.id);
    res.json({ liked: true });
  });

  r.delete('/:id/like', (req, res) => {
    const s = getStory(req);
    db.prepare('DELETE FROM story_likes WHERE story_id = ? AND user_id = ?').run(s.id, me(req));
    res.json({ liked: false });
  });

  /** Story replies go privately to the author, like a DM. */
  r.post('/:id/comments', (req, res) => {
    const s = getStory(req);
    if (!s.allow_comments) throw new HttpError(400, 'Replies are turned off for this story.');
    if (s.author_id === me(req)) throw new HttpError(400, "You can't reply to your own story.");
    if (!canReply(s.author_id, me(req))) throw new HttpError(403, 'You can’t reply to this story.');
    const { body } = z.object({ body: z.string().trim().min(1).max(500) }).parse(req.body);
    db.prepare('INSERT INTO story_comments (story_id, author_id, body) VALUES (?, ?, ?)').run(s.id, me(req), body);
    notify(db, s.author_id, me(req), 'story_reply', s.id);
    res.status(201).json({ ok: true });
  });

  /** Author only: who viewed, who liked, and the replies. */
  r.get('/:id/activity', (req, res) => {
    const s = getStory(req);
    if (s.author_id !== me(req)) throw new HttpError(403, 'Only the author can see story activity.');
    const viewers = db
      .prepare(
        `SELECT u.*, v.created_at viewed_at, EXISTS (SELECT 1 FROM story_likes l WHERE l.story_id = v.story_id AND l.user_id = u.id) liked
         FROM story_views v JOIN users u ON u.id = v.viewer_id WHERE v.story_id = ?2 AND ${NOT_BLOCKED} ORDER BY v.created_at DESC`,
      )
      .all(me(req), s.id) as unknown as (UserRow & { viewed_at: string; liked: number })[];
    const replies = db
      .prepare(
        `SELECT u.*, c.id comment_id, c.body, c.created_at commented_at FROM story_comments c
         JOIN users u ON u.id = c.author_id WHERE c.story_id = ?2 AND ${NOT_BLOCKED} ORDER BY c.id DESC`,
      )
      .all(me(req), s.id) as unknown as (UserRow & { comment_id: number; body: string; commented_at: string })[];
    res.json({
      viewers: viewers.map((v) => ({ user: authorView(v), viewedAt: v.viewed_at, liked: !!v.liked })),
      replies: replies.map((c) => ({ id: c.comment_id, body: c.body, createdAt: c.commented_at, user: authorView(c) })),
    });
  });

  return r;
}
