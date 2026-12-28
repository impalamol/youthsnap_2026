import { Router } from 'express';
import { sqlTime } from '../awards.ts';
import type { DB } from '../db.ts';
import { me, requireAuth } from '../lib.ts';
import { loadPosts } from '../views.ts';

const DAY_MS = 24 * 60 * 60_000;
const STAT_DAYS = 30;

/** Everybody starts with the Bronze gem, so with its credits. */
const START_CREDITS = 1000;
const GEMS = [
  { name: 'Bronze', credits: 1000 },
  { name: 'Silver', credits: 3000 },
  { name: 'Gold', credits: 5000 },
  { name: 'Diamond', credits: 10_000 },
  { name: 'Kohinoor', credits: 50_000 },
  { name: 'YS Celebrity', credits: 10_000_000 },
];
const CREDITS = { photo: 10, video: 20, blog: 30, challenge: 50, won: 100 };
/** Only the first posts of a day earn credits, so posting junk doesn't pay. */
const PAID_POSTS_PER_DAY = 10;

/** SnapStatistics and achievements. Everyone only sees their own. */
export function insightRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  r.get('/statistics', (req, res) => {
    const since = sqlTime(Date.now() - STAT_DAYS * DAY_MS);
    const n = (sql: string, ...params: (string | number)[]) => (db.prepare(sql).get(me(req), ...params) as { n: number }).n;
    const totals = {
      followers: n('SELECT COUNT(*) n FROM follows WHERE followee_id = ?1'),
      posts: n('SELECT COUNT(*) n FROM posts WHERE author_id = ?1'),
      likes: n('SELECT COUNT(*) n FROM post_reactions r JOIN posts p ON p.id = r.post_id WHERE p.author_id = ?1 AND r.value = 1 AND r.user_id != ?1'),
      views: n('SELECT COALESCE(SUM(view_count), 0) n FROM posts WHERE author_id = ?1'),
    };
    const recent = {
      followers: n('SELECT COUNT(*) n FROM follows WHERE followee_id = ?1 AND created_at >= ?2', since),
      posts: n('SELECT COUNT(*) n FROM posts WHERE author_id = ?1 AND created_at >= ?2', since),
      likes: n(
        'SELECT COUNT(*) n FROM post_reactions r JOIN posts p ON p.id = r.post_id WHERE p.author_id = ?1 AND r.value = 1 AND r.user_id != ?1 AND r.created_at >= ?2',
        since,
      ),
      comments: n('SELECT COUNT(*) n FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.author_id = ?1 AND c.author_id != ?1 AND c.created_at >= ?2', since),
      shares: n('SELECT COUNT(*) n FROM messages m JOIN posts p ON p.id = m.post_id WHERE p.author_id = ?1 AND m.sender_id != ?1 AND m.created_at >= ?2', since),
      people: n('SELECT COUNT(DISTINCT v.viewer_id) n FROM post_viewers v JOIN posts p ON p.id = v.post_id WHERE p.author_id = ?1 AND v.viewed_at >= ?2', since),
    };
    const ranked = (
      db
        .prepare(
          `SELECT p.id FROM posts p JOIN post_reactions r ON r.post_id = p.id AND r.value = 1 AND r.user_id != ?1
           WHERE p.author_id = ?1 AND p.archived_at IS NULL GROUP BY p.id ORDER BY COUNT(*) DESC, p.id DESC LIMIT 3`,
        )
        .all(me(req)) as { id: number }[]
    ).map((x) => x.id);
    const posts = loadPosts(db, me(req), 'p.author_id = ?1 AND p.id IN (SELECT value FROM json_each(?2))', [JSON.stringify(ranked)], 3);
    res.json({ days: STAT_DAYS, totals, recent, topPosts: posts.sort((a, b) => ranked.indexOf(a.id) - ranked.indexOf(b.id)) });
  });

  r.get('/achievements', (req, res) => {
    // Counted from the posts that exist now, so credits from a deleted post go with it.
    const paid = db
      .prepare(
        `SELECT type, COUNT(*) n FROM (
           SELECT CASE WHEN challenge_id IS NOT NULL THEN 'challenge' WHEN format = 'blog' THEN 'blog' ELSE kind END type,
             ROW_NUMBER() OVER (PARTITION BY date(created_at, '+330 minutes') ORDER BY id) place
           FROM posts WHERE author_id = ? AND (kind IN ('photo', 'video') OR format = 'blog' OR challenge_id IS NOT NULL))
         WHERE place <= ${PAID_POSTS_PER_DAY} GROUP BY type`,
      )
      .all(me(req)) as { type: 'photo' | 'video' | 'blog' | 'challenge'; n: number }[];
    const { n: won } = db
      .prepare(
        `SELECT COUNT(*) n FROM (
           SELECT p.author_id, ROW_NUMBER() OVER (PARTITION BY p.challenge_id ORDER BY COUNT(*) DESC, p.id) place
           FROM posts p
           JOIN challenges ch ON ch.id = p.challenge_id AND ch.ends_at <= datetime('now') AND ch.author_id != ?1
           JOIN post_reactions r ON r.post_id = p.id AND r.value = 1
           WHERE p.archived_at IS NULL AND p.challenge_id IN (SELECT challenge_id FROM posts WHERE author_id = ?1)
           GROUP BY p.id)
         WHERE place = 1 AND author_id = ?1`,
      )
      .get(me(req)) as { n: number };
    const count = (type: string) => paid.find((x) => x.type === type)?.n ?? 0;
    const earned = [
      { label: 'Photo posts', count: count('photo'), each: CREDITS.photo },
      { label: 'Videos', count: count('video'), each: CREDITS.video },
      { label: 'Blogs', count: count('blog'), each: CREDITS.blog },
      { label: 'Challenge entries', count: count('challenge'), each: CREDITS.challenge },
      { label: 'Challenges won', count: won, each: CREDITS.won },
    ];
    const credits = START_CREDITS + earned.reduce((sum, x) => sum + x.count * x.each, 0);
    const awards = db
      .prepare(
        `SELECT a.kind, a.period, a.post_id postId FROM awards a JOIN posts p ON p.id = a.post_id
         WHERE p.author_id = ? ORDER BY a.period DESC, a.kind LIMIT 50`,
      )
      .all(me(req));
    res.json({
      credits,
      startCredits: START_CREDITS,
      paidPostsPerDay: PAID_POSTS_PER_DAY,
      earned,
      gems: GEMS.map((g) => ({ ...g, reached: credits >= g.credits })),
      awards,
    });
  });

  return r;
}
