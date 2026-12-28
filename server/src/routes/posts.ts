import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { AWARD_KINDS, REACH, sqlTime } from '../awards.ts';
import { TOPIC_GROUPS, TOPICS } from '../topics.ts';
import { tx, type DB } from '../db.ts';
import { containsWord, HttpError, MAX_HASHTAGS, REEL_MAX_MS, TWO_MINUTE_STORY_MAX_MS, UPLOAD_PATH, VOICE_MAX_MS, VOICE_PATH, extractHashtags, extractMentions, isBlockedBetween, me, notify, requireAuth } from '../lib.ts';
import type { LinkPreviewer } from '../link-preview.ts';
import { Limiter } from '../limits.ts';
import { setPostTags, tagsSchema, tagPermission } from '../tags.ts';
import {
  CAN_OPEN_POST,
  CAN_SEE_POST,
  MAY_COME_ACROSS,
  PRIVATE_COMMENT_FILTER,
  WANTS_POST,
  authorView,
  loadPost,
  loadPosts,
  type PostRow,
  type UserRow,
} from '../views.ts';
import { countReel } from '../reels-seen.ts';
import { messagingBlockReason } from './messages.ts';
import { openChallengeFor } from './challenges.ts';

const controlsSchema = z
  .object({
    views: z.boolean(),
    dislike: z.boolean(),
    comments: z.boolean(),
    publicComments: z.boolean(),
    privateComments: z.boolean(),
    share: z.boolean(),
    download: z.boolean(),
  })
  .partial();

const videoLimit = (format?: string) => (format === 'two_minute' ? TWO_MINUTE_STORY_MAX_MS : REEL_MAX_MS);

const BODY_MAX = 2000;
const BLOG_MAX = 20_000;
const isVerse = (text: string) => text.split('\n').filter((line) => line.trim()).length >= 2;

/** What is wrong with a post's words, or null. The same rules hold when posting and when editing. */
function textProblem(kind: string, format: string | null | undefined, title: string, body: string) {
  if (format === 'blog') {
    if (!title) return 'Give your blog a title.';
    return body ? null : 'Write your blog first.';
  }
  if (body.length > BODY_MAX) return `Text can be up to ${BODY_MAX} characters.`;
  if (format === 'audio') return title ? null : 'Give your recording a title.';
  if (format === 'poem' && !isVerse(body)) return 'A poem needs at least two lines.';
  if (kind === 'text' && !body) return 'Write something to post.';
  if (kind === 'dare' && (!body || body.length > 300)) return 'A dare must be 1–300 characters.';
  return null;
}

const createSchema = z
  .object({
    kind: z.enum(['text', 'photo', 'video', 'link', 'dare']),
    body: z.string().trim().max(BLOG_MAX, 'A blog can be up to 20,000 characters.').default(''),
    title: z.string().trim().max(200).optional(), // spec: captions / titles up to 200 characters
    mediaUrl: z.string().max(500).regex(UPLOAD_PATH, 'Upload the photo or video first.').optional(),
    photos: z
      .array(z.object({ url: z.string().max(500).regex(UPLOAD_PATH), aspect: z.number().min(0.1).max(10) }))
      .min(1)
      .max(10, 'A post can have up to 10 photos.')
      .optional(),
    linkUrl: z.url({ protocol: /^https?$/, error: 'Enter a link that starts with http:// or https://.' }).max(2000).optional(),
    durationMs: z.number().int().positive().optional(), // video length, from the picker
    videoAspect: z.number().min(0.1).max(10).optional(),
    // TwoMinuteStory (plain videos are reels), Speak in Poetry, or a blog with an optional cover photo.
    format: z.enum(['two_minute', 'poem', 'blog', 'survey', 'audio']).optional(),
    topic: z.enum(TOPICS).optional(),
    survey: z
      .object({
        options: z.array(z.string().trim().min(1, 'Fill in every answer.').max(60)).min(2, 'A survey needs at least 2 answers.').max(4),
        days: z.union([z.literal(1), z.literal(3), z.literal(7)]),
      })
      .optional(),
    challengeId: z.number().int().optional(), // enter this post in a challenge
    controls: controlsSchema.default({}),
    tags: tagsSchema.default([]),
    clientKey: z.string().min(8).max(64).optional(),
  })
  .superRefine((p, ctx) => {
    const need = (ok: boolean, message: string) => ok || ctx.addIssue({ code: 'custom', message });
    const problem = textProblem(p.kind, p.format, p.title ?? '', p.body);
    need(!problem, problem ?? '');
    need(!['photo', 'video'].includes(p.kind) || !!p.mediaUrl || (p.kind === 'photo' && !!p.photos), 'Attach a photo or video.');
    // Spec #ShowTheWorld: Entertainment & Acts videos are limited to 1 minute.
    // TwoMinuteStory gets 2 minutes.
    need(p.format !== 'two_minute' || p.kind === 'video', 'A TwoMinuteStory must be a video.');
    need(p.format !== 'poem' || p.kind === 'text', 'A poem is a text post.');
    need(p.format !== 'blog' || p.kind === 'text' || p.kind === 'photo', 'A blog is text with an optional cover photo.');
    need(p.format !== 'audio' || (p.kind === 'text' && VOICE_PATH.test(p.mediaUrl ?? '')), 'Record something first.');
    need(p.format !== 'audio' || (!!p.durationMs && p.durationMs <= VOICE_MAX_MS + 1000), 'A recording can be up to 2 minutes.');
    need(p.format !== 'survey' || (p.kind === 'text' && !!p.survey), 'A survey needs a question and answers.');
    need(new Set(p.survey?.options.map((o) => o.toLowerCase())).size === (p.survey?.options.length ?? 0), 'Two answers are the same.');
    need(p.format !== 'blog' || !p.challengeId, 'A blog cannot enter a challenge.');
    need(
      p.kind !== 'video' || (!!p.durationMs && p.durationMs <= videoLimit(p.format) + 500),
      p.format === 'two_minute' ? 'A TwoMinuteStory can be at most 2 minutes.' : 'Short videos can be at most 60 seconds.',
    );
    need(p.kind !== 'link' || !!p.linkUrl, 'Add a link.');
  });

const editSchema = z.object({
  title: z.string().trim().max(200).default(''),
  body: z.string().trim().max(BLOG_MAX, 'A blog can be up to 20,000 characters.'),
});

const MAX_PINNED = 3;
const HISTORY_SIZE = 50;
const MAX_MENTIONS = 20;
const RESHARES_IN_FEED = 5;
/** More than one page, because some of them are hidden from the viewer. */
const RANKED_POSTS = 500;

const commentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  isPrivate: z.boolean().default(false),
  parentId: z.number().int().optional(),
});

export function postRoutes(db: DB, previewLink: LinkPreviewer) {
  const r = Router();
  r.use(requireAuth);
  const previews = new Limiter(30, 60 * 60_000);

  /** Looks the link up after the post is saved, so a slow website doesn't hold up posting. */
  const addPreview = async (postId: number, userId: number, url: string) => {
    try {
      previews.use(String(userId));
      const preview = await previewLink(url);
      if (preview) db.prepare('UPDATE posts SET link_title = ?, link_description = ? WHERE id = ?').run(preview.title, preview.description, postId);
    } catch {
      // The post is fine without a preview.
    }
  };
  const getUser = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;

  const getRow = (req: Request) => {
    const row = db.prepare(`SELECT p.* FROM posts p WHERE p.id = ?2 AND ${CAN_OPEN_POST}`).get(me(req), Number(req.params.id)) as
      | PostRow
      | undefined;
    if (!row) throw new HttpError(404, 'Post not found.');
    return row;
  };

  /** Tells people written as @name, if they let this person tag them and can see the post. `skip`: people told already. */
  const notifyMentions = (postId: number, actorId: number, text: string, skip: number[] = []) => {
    for (const snapname of extractMentions(text).slice(0, MAX_MENTIONS)) {
      const user = db.prepare('SELECT * FROM users WHERE snapname = ? COLLATE NOCASE AND verified = 1').get(snapname) as UserRow | undefined;
      if (!user || user.id === actorId || skip.includes(user.id) || isBlockedBetween(db, actorId, user.id)) continue;
      const allowed = tagPermission(user);
      if (allowed === 'nobody') continue;
      if (allowed === 'following' && !db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(user.id, actorId)) continue;
      if (!db.prepare(`SELECT 1 FROM posts p WHERE p.id = ?2 AND ${CAN_SEE_POST}`).get(user.id, postId)) continue;
      notify(db, user.id, actorId, 'mention', postId);
    }
  };

  /** `following` = me + people I follow; `discover` = everyone. Paginate with ?before=<post id>. */
  r.get('/feed', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const scope =
      req.query.scope === 'discover'
        ? '1'
        : '(p.author_id = ?1 OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1))';
    const posts = loadPosts(db, me(req), `${scope} AND p.id < ?2 AND ${CAN_SEE_POST} AND ${WANTS_POST}`, [before]);
    if (req.query.scope !== 'discover' && !req.query.before) {
      // Posts of other people that someone you follow reshared lately, placed by the time of the reshare. Not at the
      // very end: the app asks for the next page with the id of the last post.
      const reshared = loadPosts(
        db,
        me(req),
        `p.author_id != ?1 AND p.author_id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1) AND ${CAN_SEE_POST} AND ${WANTS_POST}
         AND p.id IN (SELECT x.post_id FROM reshares x JOIN follows f ON f.followee_id = x.user_id AND f.follower_id = ?1
           WHERE x.created_at > datetime('now', '-3 days') ORDER BY x.created_at DESC LIMIT 30)`,
        [],
        RESHARES_IN_FEED,
      );
      for (const post of reshared) {
        const at = posts.findIndex((p) => (p.resharedBy && p.author.snapname === post.author.snapname ? p.resharedBy.at : p.createdAt) <= post.resharedBy!.at);
        posts.splice(at === -1 ? Math.max(0, posts.length - 1) : at, 0, post);
      }
    }
    res.json({ posts });
  });

  /** Videos, newest first: reels by default, or ?format=two_minute for TwoMinuteStories. */
  r.get('/reels', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const format = req.query.format === 'two_minute' ? "p.format = 'two_minute'" : 'p.format IS NULL';
    res.json({ posts: loadPosts(db, me(req), `p.kind = 'video' AND ${format} AND p.id < ?2 AND ${CAN_SEE_POST} AND ${WANTS_POST}`, [before], 10) });
  });

  /** Explore grid: photos and videos from people the viewer doesn't follow yet, newest first. */
  r.get('/explore', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const where = `p.kind IN ('photo', 'video') AND p.author_id != ?1 AND p.id < ?2
      AND p.author_id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1) AND ${CAN_SEE_POST} AND ${WANTS_POST}`;
    res.json({ posts: loadPosts(db, me(req), where, [before], 30) });
  });

  /** The signed-in user's archived posts. */
  r.get('/archived', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    res.json({ posts: loadPosts(db, me(req), 'p.author_id = ?1 AND p.archived_at IS NOT NULL AND p.id < ?2', [before], 30) });
  });

  r.get('/save-categories', (req, res) => {
    const rows = db.prepare('SELECT category, COUNT(*) count FROM saved_posts WHERE user_id = ? GROUP BY category ORDER BY MAX(created_at) DESC').all(me(req));
    res.json({ categories: rows });
  });

  r.get('/saved', (req, res) => {
    const category = req.query.category ? String(req.query.category) : null;
    const posts = loadPosts(
      db,
      me(req),
      `p.id IN (SELECT post_id FROM saved_posts WHERE user_id = ?1 AND (?2 IS NULL OR category = ?2)) AND p.id < ?3 AND ${CAN_SEE_POST}`,
      [category, Number(req.query.before) || Number.MAX_SAFE_INTEGER],
      50,
    );
    const categories = db
      .prepare('SELECT category, COUNT(*) count FROM saved_posts WHERE user_id = ? GROUP BY category ORDER BY category')
      .all(me(req));
    res.json({ posts, categories });
  });

  r.get('/hashtag/:tag', (req, res) => {
    const tag = String(req.params.tag).toLowerCase();
    const posts = loadPosts(db, me(req), `p.id IN (SELECT post_id FROM post_hashtags WHERE tag = ?2) AND p.id < ?3 AND ${CAN_SEE_POST}`, [tag, Number(req.query.before) || Number.MAX_SAFE_INTEGER]);
    const { n } = db
      .prepare(`SELECT COUNT(*) n FROM post_hashtags h JOIN posts p ON p.id = h.post_id WHERE h.tag = ?2 AND ${CAN_SEE_POST}`)
      .get(me(req), tag) as { n: number };
    res.json({ tag, postCount: n, posts });
  });

  /**
   * Ids of the posts that reached the most people in the last 7 days, best first. The same for everyone, so once
   * counting gets slow the result is kept for a minute.
   */
  const rankings = new Map<string, { ids: string; until: number }>();
  const ranking = (topics?: string[]) => {
    const now = Date.now();
    const key = topics?.join() ?? '';
    const kept = rankings.get(key);
    if (kept && kept.until > now) return kept.ids;
    const rows = db
      .prepare(
        `SELECT x.post_id id FROM (${REACH}) x JOIN posts p ON p.id = x.post_id
         WHERE p.archived_at IS NULL AND (?3 IS NULL OR p.topic IN (SELECT value FROM json_each(?3)))
         GROUP BY x.post_id ORDER BY COUNT(*) DESC, x.post_id DESC LIMIT ${RANKED_POSTS}`,
      )
      .all(sqlTime(now - 7 * 24 * 60 * 60_000), sqlTime(now + 1000), topics ? JSON.stringify(topics) : null) as { id: number }[];
    const ids = JSON.stringify(rows.map((x) => x.id));
    if (Date.now() - now > 100) rankings.set(key, { ids, until: Date.now() + 60_000 });
    return ids;
  };

  /** What most people saw or shared in the last 7 days, of all posts or only of some topics, as far as the viewer may see it. */
  const trendingPosts = (viewerId: number, topics?: string[]) => {
    const order = (
      db
        .prepare(`SELECT p.id FROM json_each(?2) j JOIN posts p ON p.id = j.value WHERE ${CAN_SEE_POST} AND ${WANTS_POST} ORDER BY j.key LIMIT 30`)
        .all(viewerId, ranking(topics)) as { id: number }[]
    ).map((x) => x.id);
    const posts = loadPosts(db, viewerId, `p.id IN (SELECT value FROM json_each(?2)) AND ${CAN_SEE_POST} AND ${WANTS_POST}`, [JSON.stringify(order)], 30);
    return posts.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  };

  r.get('/trending', (req, res) => {
    if (req.query.before) return void res.json({ posts: [] });
    const posts = trendingPosts(me(req));
    const winners = AWARD_KINDS.flatMap((kind) => {
      const last = db.prepare('SELECT post_id FROM awards WHERE kind = ? ORDER BY period DESC LIMIT 1').get(kind) as { post_id: number | null } | undefined;
      const post = last?.post_id ? loadPosts(db, me(req), `p.id = ?2 AND ${CAN_SEE_POST}`, [last.post_id], 1)[0] : undefined;
      return post ? [{ kind, post }] : [];
    });
    res.json({ posts, winners });
  });

  /** SnapForU: posts of one topic (?topic=movies) or a whole group (?topic=tech), trending ones or the newest (?sort=new). */
  r.get('/foryou', (req, res) => {
    const topic = String(req.query.topic ?? '');
    const topics = Object.hasOwn(TOPIC_GROUPS, topic) ? TOPIC_GROUPS[topic] : TOPICS.includes(topic) ? [topic] : null;
    if (!topics) throw new HttpError(400, 'Choose a SnapForU topic.');
    if (req.query.sort !== 'new') return void res.json({ posts: req.query.before ? [] : trendingPosts(me(req), topics) });
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    res.json({ posts: loadPosts(db, me(req), `p.topic IN (SELECT value FROM json_each(?3)) AND p.id < ?2 AND ${CAN_SEE_POST} AND ${WANTS_POST}`, [before, JSON.stringify(topics)]) });
  });

  r.get('/trending-hashtags', (req, res) => {
    const tags = db
      .prepare(
        `SELECT h.tag, COUNT(*) count FROM post_hashtags h JOIN posts p ON p.id = h.post_id
         WHERE p.created_at > datetime('now', '-7 days') AND ${CAN_SEE_POST} GROUP BY h.tag ORDER BY count DESC LIMIT 10`,
      )
      .all(me(req));
    res.json({ tags });
  });

  r.post('/', (req, res) => {
    const input = createSchema.parse(req.body);
    const { clientKey, ...content } = input;
    const clientHash = clientKey ? createHash('sha256').update(JSON.stringify(content)).digest('hex') : null;
    const sent =
      clientKey && (db.prepare('SELECT id, client_hash FROM posts WHERE author_id = ? AND client_key = ?').get(me(req), clientKey) as { id: number; client_hash: string | null } | undefined);
    if (sent) {
      if (sent.client_hash && sent.client_hash !== clientHash) throw new HttpError(409, 'This was posted already. Open the post on your profile to change it.');
      return void res.status(201).json({ post: loadPost(db, me(req), sent.id) });
    }
    const text = `${input.title ?? ''} ${input.body}`;
    const challenge = input.challengeId ? openChallengeFor(db, me(req), input.challengeId, input.kind) : null;
    // Entries carry the challenge's hashtags even if the author doesn't type them.
    const tags = [...new Set([...extractHashtags(text), ...(challenge?.hashtags.split(' ') ?? [])])];
    if (tags.length > MAX_HASHTAGS) throw new HttpError(400, `Use at most ${MAX_HASHTAGS} hashtags per post.`);
    const c = input.controls;
    const photos = input.kind !== 'photo' ? [] : (input.photos ?? [{ url: input.mediaUrl!, aspect: 1 }]);
    const flag = (v: boolean | undefined, dflt: boolean) => ((v ?? dflt) ? 1 : 0);

    const id = tx(db, () => {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO posts (author_id, kind, body, title, media_url, link_url, duration_ms, media_aspect, format, topic, challenge_id, allow_views, allow_dislike,
             allow_comments, allow_public_comments, allow_private_comments, allow_share, allow_download, client_key, client_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          me(req),
          input.kind,
          input.body,
          input.title ?? null,
          input.kind === 'photo' ? (photos[0]?.url ?? null) : (input.mediaUrl ?? null),
          input.linkUrl ?? null,
          input.kind === 'video' ? Math.min(input.durationMs!, videoLimit(input.format)) : input.format === 'audio' ? Math.min(input.durationMs!, VOICE_MAX_MS) : null,
          input.kind === 'video' ? (input.videoAspect ?? null) : null,
          input.format ?? null,
          input.topic ?? null,
          challenge?.id ?? null,
          flag(c.views, true),
          flag(c.dislike, false),
          flag(c.comments, true),
          flag(c.publicComments, true),
          flag(c.privateComments, true),
          flag(c.share, true),
          flag(c.download, true),
          input.clientKey ?? null,
          clientHash,
        );
      const insertTag = db.prepare('INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)');
      for (const tag of tags) insertTag.run(lastInsertRowid, tag);
      const insertPhoto = db.prepare('INSERT INTO post_photos (post_id, position, url, aspect) VALUES (?, ?, ?, ?)');
      photos.forEach((photo, i) => insertPhoto.run(lastInsertRowid, i, photo.url, photo.aspect));
      if (input.format === 'survey') {
        db.prepare("INSERT INTO surveys (post_id, ends_at) VALUES (?, datetime('now', ?))").run(lastInsertRowid, `+${input.survey!.days} days`);
        const addOption = db.prepare('INSERT INTO survey_options (post_id, label) VALUES (?, ?)');
        for (const label of input.survey!.options) addOption.run(lastInsertRowid, label);
      }
      if (input.tags.length) setPostTags(db, Number(lastInsertRowid), getUser(me(req)), input.tags);
      if (challenge) notify(db, challenge.author_id, me(req), 'challenge_entry', challenge.id);
      return Number(lastInsertRowid);
    });
    const tagged = db.prepare('SELECT user_id FROM post_tags WHERE post_id = ?').all(id) as { user_id: number }[];
    notifyMentions(id, me(req), `${input.title ?? ''} ${input.body}`, tagged.map((x) => x.user_id));
    if (input.kind === 'link') void addPreview(id, me(req), input.linkUrl!);
    res.status(201).json({ post: loadPost(db, me(req), id) });
  });

  /** The viewer's last viewed posts, newest first. One page only. */
  r.get('/history', (req, res) => {
    if (req.query.before) return void res.json({ posts: [] });
    const order = (
      db.prepare('SELECT post_id FROM post_history WHERE user_id = ? ORDER BY viewed_at DESC').all(me(req)) as { post_id: number }[]
    ).map((x) => x.post_id);
    const posts = loadPosts(db, me(req), `p.id IN (SELECT post_id FROM post_history WHERE user_id = ?1) AND ${CAN_OPEN_POST}`, [], HISTORY_SIZE);
    res.json({ posts: posts.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) });
  });

  r.delete('/history', (req, res) => {
    db.prepare('DELETE FROM post_history WHERE user_id = ?').run(me(req));
    res.status(204).end();
  });

  r.get('/:id', (req, res) => res.json({ post: loadPost(db, me(req), getRow(req).id) }));

  r.patch('/:id/controls', (req, res) => {
    const row = getRow(req);
    if (row.author_id !== me(req)) throw new HttpError(403, 'Only the author can change post controls.');
    const c = controlsSchema.parse(req.body);
    const map: Record<keyof typeof c, string> = {
      views: 'allow_views',
      dislike: 'allow_dislike',
      comments: 'allow_comments',
      publicComments: 'allow_public_comments',
      privateComments: 'allow_private_comments',
      share: 'allow_share',
      download: 'allow_download',
    };
    for (const [key, column] of Object.entries(map)) {
      const value = c[key as keyof typeof c];
      if (value !== undefined) db.prepare(`UPDATE posts SET ${column} = ? WHERE id = ?`).run(value ? 1 : 0, row.id);
    }
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  const getOwnRow = (req: Request) => {
    const row = getRow(req);
    if (row.author_id !== me(req)) throw new HttpError(403, 'You can only change your own posts.');
    return row;
  };

  /** Edits the title and text. Photos, videos and links stay as they were posted. */
  r.patch('/:id', (req, res) => {
    const row = getOwnRow(req);
    const input = editSchema.parse(req.body);
    const title = input.title || null;
    const problem = textProblem(row.kind, row.format, input.title, input.body);
    if (problem) throw new HttpError(400, problem);
    const entry = row.challenge_id
      ? (db.prepare('SELECT hashtags FROM challenges WHERE id = ?').get(row.challenge_id) as { hashtags: string } | undefined)
      : undefined;
    const tags = [...new Set([...extractHashtags(`${title ?? ''} ${input.body}`), ...(entry?.hashtags.split(' ').filter(Boolean) ?? [])])];
    if (tags.length > MAX_HASHTAGS) throw new HttpError(400, `Use at most ${MAX_HASHTAGS} hashtags per post.`);
    if (title !== row.title || input.body !== row.body) {
      // People voted on the question as it was.
      if (row.format === 'survey' && db.prepare('SELECT 1 FROM survey_votes WHERE post_id = ?').get(row.id)) {
        throw new HttpError(400, 'People have already voted, so the question can’t change.');
      }
      tx(db, () => {
        db.prepare("UPDATE posts SET title = ?, body = ?, edited_at = datetime('now') WHERE id = ?").run(title, input.body, row.id);
        db.prepare('DELETE FROM post_hashtags WHERE post_id = ?').run(row.id);
        const insertTag = db.prepare('INSERT INTO post_hashtags (post_id, tag) VALUES (?, ?)');
        for (const tag of tags) insertTag.run(row.id, tag);
      });
      // Only names that are new in the text, so an edit doesn't tell the same people again.
      const old = new Set(extractMentions(`${row.title ?? ''} ${row.body}`));
      const added = extractMentions(`${title ?? ''} ${input.body}`).filter((x) => !old.has(x));
      notifyMentions(row.id, me(req), added.map((x) => `@${x}`).join(' '));
    }
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  /** Replaces the people tagged in the post. */
  r.put('/:id/tags', (req, res) => {
    const row = getOwnRow(req);
    const { tags } = z.object({ tags: tagsSchema }).parse(req.body);
    tx(db, () => setPostTags(db, row.id, getUser(me(req)), tags));
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  /** One vote per person, and it stays: otherwise people would vote just to see the result and switch. */
  r.post('/:id/vote', (req, res) => {
    const row = getRow(req);
    const { optionId } = z.object({ optionId: z.number().int() }).parse(req.body);
    const survey = db.prepare("SELECT ends_at <= datetime('now') ended FROM surveys WHERE post_id = ?").get(row.id) as { ended: number } | undefined;
    if (!survey) throw new HttpError(400, 'This post is not a survey.');
    if (survey.ended) throw new HttpError(400, 'This survey has ended.');
    if (!db.prepare('SELECT 1 FROM survey_options WHERE id = ? AND post_id = ?').get(optionId, row.id)) throw new HttpError(400, 'Choose one of the answers.');
    const { changes } = db.prepare('INSERT OR IGNORE INTO survey_votes (post_id, user_id, option_id) VALUES (?, ?, ?)').run(row.id, me(req), optionId);
    if (!changes) throw new HttpError(400, 'You have already voted.');
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  /** Lets a tagged person take their own name off a post. */
  r.delete('/:id/tags/me', (req, res) => {
    const row = getRow(req);
    db.prepare('DELETE FROM post_tags WHERE post_id = ? AND user_id = ?').run(row.id, me(req));
    db.prepare("DELETE FROM notifications WHERE type = 'tag' AND user_id = ? AND entity_id = ?").run(me(req), row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.put('/:id/pin', (req, res) => {
    const row = getOwnRow(req);
    if (row.archived_at) throw new HttpError(400, 'Show this post on your profile again before pinning it.');
    const { n } = db
      .prepare('SELECT COUNT(*) n FROM posts WHERE author_id = ? AND pinned_at IS NOT NULL AND id != ?')
      .get(me(req), row.id) as { n: number };
    if (n >= MAX_PINNED) throw new HttpError(400, `You can pin up to ${MAX_PINNED} posts. Unpin one first.`);
    db.prepare("UPDATE posts SET pinned_at = datetime('now') WHERE id = ?").run(row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.delete('/:id/pin', (req, res) => {
    const row = getOwnRow(req);
    db.prepare('UPDATE posts SET pinned_at = NULL WHERE id = ?').run(row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  /** Hides a post from everyone, keeping its likes and comments for when it comes back. */
  r.put('/:id/archive', (req, res) => {
    const row = getOwnRow(req);
    db.prepare("UPDATE posts SET archived_at = datetime('now'), pinned_at = NULL WHERE id = ?").run(row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.delete('/:id/archive', (req, res) => {
    const row = getOwnRow(req);
    db.prepare('UPDATE posts SET archived_at = NULL WHERE id = ?').run(row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.delete('/:id', (req, res) => {
    const row = getRow(req);
    if (row.author_id !== me(req)) throw new HttpError(403, 'You can only delete your own posts.');
    db.prepare('DELETE FROM posts WHERE id = ?').run(row.id);
    res.status(204).end();
  });

  /** value: 1 = like, -1 = dislike, 0 = clear. */
  r.post('/:id/react', (req, res) => {
    const row = getRow(req);
    const { value } = z.object({ value: z.union([z.literal(1), z.literal(-1), z.literal(0)]) }).parse(req.body);
    if (value === -1 && !row.allow_dislike) throw new HttpError(400, 'Dislikes are turned off for this post.');
    if (value === 0) {
      db.prepare('DELETE FROM post_reactions WHERE post_id = ? AND user_id = ?').run(row.id, me(req));
    } else {
      db.prepare(
        `INSERT INTO post_reactions (post_id, user_id, value) VALUES (?, ?, ?)
         ON CONFLICT (post_id, user_id) DO UPDATE SET value = excluded.value, created_at = datetime('now')`,
      ).run(row.id, me(req), value);
      if (value === 1) notify(db, row.author_id, me(req), 'like', row.id);
    }
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  /** Adds to the viewer's own "Last viewed" list, which keeps the newest 50. */
  const remember = (userId: number, postIds: number[]) => {
    const add = db.prepare(
      `INSERT INTO post_history (user_id, post_id, viewed_at) SELECT ?1, p.id, ?3 FROM posts p WHERE p.id = ?2 AND ${CAN_OPEN_POST}
       ON CONFLICT (user_id, post_id) DO UPDATE SET viewed_at = excluded.viewed_at`,
    );
    const now = Date.now();
    postIds.forEach((id, i) => add.run(userId, id, now + i)); // later in the list = seen later
    db.prepare(
      `DELETE FROM post_history WHERE user_id = ?1
         AND post_id NOT IN (SELECT post_id FROM post_history WHERE user_id = ?1 ORDER BY viewed_at DESC LIMIT ${HISTORY_SIZE})`,
    ).run(userId);
  };

  /** Posts that were on screen in a feed, in the order they were seen. */
  r.post('/history', (req, res) => {
    const { ids } = z.object({ ids: z.array(z.number().int()).max(50) }).parse(req.body);
    tx(db, () => remember(me(req), ids));
    res.status(204).end();
  });

  r.post('/:id/view', (req, res) => {
    const row = getRow(req);
    remember(me(req), [row.id]);
    if (row.author_id !== me(req)) {
      db.prepare('UPDATE posts SET view_count = view_count + 1 WHERE id = ?').run(row.id);
      db.prepare('INSERT OR IGNORE INTO post_viewers (post_id, viewer_id) VALUES (?, ?)').run(row.id, me(req));
    }
    if (req.body?.reel === true && row.kind === 'video') countReel(db, me(req));
    res.status(204).end();
  });

  /** "Not interested": keeps the post out of the viewer's feeds. */
  r.put('/:id/hide', (req, res) => {
    db.prepare('INSERT OR IGNORE INTO hidden_posts (user_id, post_id) VALUES (?, ?)').run(me(req), getRow(req).id);
    res.status(204).end();
  });

  /** Shows the post to the people who follow you. Only posts everyone may see can be reshared. */
  r.put('/:id/reshare', (req, res) => {
    const row = getRow(req);
    if (row.author_id === me(req)) throw new HttpError(400, 'This is your own post.');
    if (!row.allow_share) throw new HttpError(400, 'Sharing is turned off for this post.');
    if (getUser(row.author_id).is_private) throw new HttpError(400, 'Posts of private accounts can’t be reshared.');
    const { changes } = db.prepare('INSERT OR IGNORE INTO reshares (user_id, post_id) VALUES (?, ?)').run(me(req), row.id);
    if (changes) notify(db, row.author_id, me(req), 'reshare', row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.delete('/:id/reshare', (req, res) => {
    const row = getRow(req);
    db.prepare('DELETE FROM reshares WHERE user_id = ? AND post_id = ?').run(me(req), row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.put('/:id/save', (req, res) => {
    const row = getRow(req);
    const { category } = z.object({ category: z.string().trim().min(1).max(40).default('Save for later') }).parse(req.body ?? {});
    db.prepare(
      `INSERT INTO saved_posts (user_id, post_id, category) VALUES (?, ?, ?)
       ON CONFLICT (user_id, post_id) DO UPDATE SET category = excluded.category`,
    ).run(me(req), row.id, category);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.delete('/:id/save', (req, res) => {
    const row = getRow(req);
    db.prepare('DELETE FROM saved_posts WHERE user_id = ? AND post_id = ?').run(me(req), row.id);
    res.json({ post: loadPost(db, me(req), row.id) });
  });

  r.get('/:id/comments', (req, res) => {
    const row = getRow(req);
    const comments = db
      .prepare(
        `SELECT c.*, u.snapname, u.first_name, u.last_name, u.nickname, u.native_name, u.avatar_url, u.activity_status, u.star_rank,
           (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) likes,
           EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?2) liked
         FROM comments c JOIN users u ON u.id = c.author_id
         WHERE c.post_id = ?1 AND ${PRIVATE_COMMENT_FILTER}
         ORDER BY c.id`,
      )
      .all(row.id, me(req)) as unknown as (UserRow & { id: number; parent_id: number | null; body: string; is_private: number; hidden: number; author_id: number; created_at: string; likes: number; liked: number })[];
    res.json({
      canCommentPrivately: row.author_id === me(req) || messagingBlockReason(db, getUser(me(req)), getUser(row.author_id)) === null,
      comments: comments.map((c) => ({
        id: c.id,
        parentId: c.parent_id,
        body: c.body,
        isPrivate: !!c.is_private,
        // Only the post's author is told; the commenter just sees their comment as usual.
        hidden: !!c.hidden && row.author_id === me(req),
        createdAt: c.created_at,
        author: authorView(c),
        isMine: c.author_id === me(req),
        likes: c.likes,
        liked: !!c.liked,
      })),
    });
  });

  r.post('/:id/comments', (req, res) => {
    const row = getRow(req);
    const input = commentSchema.parse(req.body);
    if (!row.allow_comments) throw new HttpError(400, 'Comments are turned off for this post.');
    if (input.isPrivate && !row.allow_private_comments) throw new HttpError(400, 'Private comments are turned off.');
    if (!input.isPrivate && !row.allow_public_comments) throw new HttpError(400, 'Only private comments are allowed here.');

    // Speak in Poetry: a poem is answered in poetry. Replies under a comment can be plain talk.
    if (row.format === 'poem' && !input.parentId && !isVerse(input.body)) {
      throw new HttpError(400, 'Answer this poem in poetry: write at least two lines.');
    }

    let parentAuthor: number | undefined;
    let isPrivate = input.isPrivate;
    if (input.parentId) {
      const parent = db
        .prepare(`SELECT c.author_id, c.is_private FROM comments c WHERE c.post_id = ?1 AND c.id = ?3 AND ${PRIVATE_COMMENT_FILTER}`)
        .get(row.id, me(req), input.parentId) as
        | { author_id: number; is_private: number }
        | undefined;
      if (!parent) throw new HttpError(400, 'The comment you replied to no longer exists.');
      parentAuthor = parent.author_id;
      if (parent.is_private) isPrivate = true;
    }
    if (isPrivate) {
      // Private words reach a person directly, so they follow the messaging rules (blocks, teen safety).
      const self = getUser(me(req));
      for (const id of new Set([row.author_id, parentAuthor ?? row.author_id])) {
        if (id !== self.id && messagingBlockReason(db, self, getUser(id)) !== null) throw new HttpError(403, 'You can’t comment privately here.');
      }
    }
    const { hidden_words } = db.prepare('SELECT hidden_words FROM users WHERE id = ?').get(row.author_id) as { hidden_words: string };
    const hidden = row.author_id !== me(req) && containsWord(input.body, JSON.parse(hidden_words));
    const { lastInsertRowid } = db
      .prepare('INSERT INTO comments (post_id, author_id, parent_id, body, is_private, hidden) VALUES (?, ?, ?, ?, ?, ?)')
      .run(row.id, me(req), input.parentId ?? null, input.body, isPrivate ? 1 : 0, hidden ? 1 : 0);
    if (!hidden) notify(db, row.author_id, me(req), 'comment', row.id);
    if (!hidden && parentAuthor && parentAuthor !== row.author_id) notify(db, parentAuthor, me(req), 'reply', row.id);
    if (!hidden && !isPrivate) notifyMentions(row.id, me(req), input.body, [row.author_id, parentAuthor ?? 0]);
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  r.put('/:id/comments/:commentId/like', (req, res) => {
    const row = getRow(req);
    // Private comments can only be liked by those who can read them.
    const comment = db
      .prepare(`SELECT c.id, c.author_id FROM comments c WHERE c.post_id = ?1 AND c.id = ?3 AND ${PRIVATE_COMMENT_FILTER}`)
      .get(row.id, me(req), Number(req.params.commentId)) as { id: number; author_id: number } | undefined;
    if (!comment) throw new HttpError(404, 'Comment not found.');
    const { changes } = db.prepare('INSERT OR IGNORE INTO comment_likes (comment_id, user_id) VALUES (?, ?)').run(comment.id, me(req));
    if (changes) notify(db, comment.author_id, me(req), 'comment_like', row.id);
    res.status(204).end();
  });

  r.delete('/:id/comments/:commentId/like', (req, res) => {
    db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').run(Number(req.params.commentId), me(req));
    res.status(204).end();
  });

  /** Who liked a post, newest first. */
  r.get('/:id/likes', (req, res) => {
    const row = getRow(req);
    const users = db
      .prepare(
        `SELECT u.* FROM post_reactions x JOIN users u ON u.id = x.user_id
         WHERE x.post_id = ?2 AND x.value = 1 AND (u.id = ?1 OR ?1 = ?3 OR ${MAY_COME_ACROSS})
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         ORDER BY x.created_at DESC, x.rowid DESC LIMIT 200`,
      )
      .all(me(req), row.id, row.author_id) as unknown as UserRow[];
    res.json({ users: users.map(authorView) });
  });

  r.delete('/:id/comments/:commentId', (req, res) => {
    const row = getRow(req);
    // Comment authors and post authors may delete.
    const { changes } = db
      .prepare('DELETE FROM comments WHERE id = ? AND post_id = ? AND (author_id = ? OR ? = ?)')
      .run(Number(req.params.commentId), row.id, me(req), row.author_id, me(req));
    if (!changes) throw new HttpError(404, 'Comment not found.');
    res.status(204).end();
  });

  return r;
}

export function searchRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);
  r.get('/', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 1) {
      res.json({ users: [], hashtags: [], posts: [] });
      return;
    }
    const like = `%${q.replace(/^[@#]/, '').replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const users = db
      .prepare(
        `SELECT u.* FROM users u WHERE u.verified = 1 AND (u.snapname LIKE ?2 ESCAPE '\\' OR u.first_name || ' ' || u.last_name LIKE ?2 ESCAPE '\\'
           OR u.nickname LIKE ?2 ESCAPE '\\' OR u.native_name LIKE ?2 ESCAPE '\\')
           AND (u.id = ?1 OR u.snapname = ?3 OR ${MAY_COME_ACROSS})
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         LIMIT 20`,
      )
      .all(me(req), like, q.replace(/^@/, '')) as unknown as UserRow[];
    const hashtags = db
      .prepare(
        `SELECT h.tag, COUNT(*) count FROM post_hashtags h JOIN posts p ON p.id = h.post_id
         WHERE h.tag LIKE ?2 ESCAPE '\\' AND ${CAN_SEE_POST} GROUP BY h.tag ORDER BY count DESC LIMIT 10`,
      )
      .all(me(req), like);
    // CAN_SEE_POST binds the viewer as ?1, so the search term goes in ?2.
    const posts = loadPosts(db, me(req), `(p.body LIKE ?2 ESCAPE '\\' OR p.title LIKE ?2 ESCAPE '\\') AND ${CAN_SEE_POST}`, [like]);
    res.json({ users: users.map(authorView), hashtags, posts });
  });
  return r;
}
