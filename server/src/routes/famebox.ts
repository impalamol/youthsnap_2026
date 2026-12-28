import { Router } from 'express';
import { INDIA_MS, sqlTime } from '../awards.ts';
import type { DB } from '../db.ts';
import { me, requireAuth } from '../lib.ts';
import { CAN_SEE_POST, loadPosts } from '../views.ts';

const DAY_MS = 24 * 60 * 60_000;
/** Active means this week; the photo or video in the frame may be a bit older. */
const ACTIVE_DAYS = 7;
const MEDIA_DAYS = 30;
/** Nobody is in the frame again within this many days. */
const REST_DAYS = 30;
/** Points for good activity: 3 for a post, 1 for a comment or a like given. */
const GOOD_ACTIVITY = 5;
/** FameBox helps people grow, so those who are well known already are left out. */
const KNOWN_FOLLOWERS = 10_000;
/** How many random people are compared, so it stays quick with millions of accounts. */
const DRAW = 300;
const PAST = 7;

const dayOf = (ms: number) => new Date(ms + INDIA_MS).toISOString().slice(0, 10);

const MEDIA = `p.kind IN ('photo', 'video') AND p.archived_at IS NULL AND p.created_at >= ?1
  AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'post' AND r.target_id = p.id AND r.status = 'open')`;

/**
 * FameBox puts one person a day in front of everyone, to help them grow: a random one of the people with good
 * activity. Only public accounts of adults take part, and nobody with an open report against them.
 */
export function pickFrame(db: DB, now = Date.now()) {
  const day = dayOf(now);
  if (db.prepare('SELECT 1 FROM famebox WHERE day = ?').get(day)) return;
  const mediaSince = sqlTime(now - MEDIA_DAYS * DAY_MS);
  const person = db
    .prepare(
      `WITH drawn AS (
         SELECT u.id FROM users u
         WHERE u.id IN (SELECT p.author_id FROM posts p WHERE ${MEDIA})
           AND u.id IN (SELECT author_id FROM posts WHERE created_at >= ?2)
           AND u.is_private = 0 AND u.dob <= date(?3, '-18 years')
           AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status = 'open')
           AND u.id NOT IN (SELECT user_id FROM famebox WHERE day > ?4)
           AND (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) < ${KNOWN_FOLLOWERS}
         ORDER BY random() LIMIT ${DRAW})
       SELECT d.id FROM drawn d
       ORDER BY 3 * (SELECT COUNT(*) FROM posts WHERE author_id = d.id AND created_at >= ?2)
         + (SELECT COUNT(*) FROM comments WHERE author_id = d.id AND created_at >= ?2)
         + (SELECT COUNT(*) FROM post_reactions WHERE user_id = d.id AND value = 1 AND created_at >= ?2) >= ${GOOD_ACTIVITY} DESC, random() LIMIT 1`,
    )
    .get(mediaSince, sqlTime(now - ACTIVE_DAYS * DAY_MS), day, dayOf(now - REST_DAYS * DAY_MS)) as { id: number } | undefined;
  // Their best recent video, or else their best photo.
  const winner =
    person &&
    (db
      .prepare(
        `SELECT p.id, p.author_id FROM posts p WHERE p.author_id = ?2 AND ${MEDIA}
         ORDER BY p.kind = 'video' DESC, (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1) DESC, p.id DESC LIMIT 1`,
      )
      .get(mediaSince, person.id) as { id: number; author_id: number });
  // Nobody yet: asked again later in the day.
  if (!winner) return;
  const { changes } = db.prepare('INSERT OR IGNORE INTO famebox (day, user_id, post_id) VALUES (?, ?, ?)').run(day, winner.author_id, winner.id);
  if (changes) db.prepare("INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?1, ?1, 'famebox', ?2)").run(winner.author_id, winner.id);
}

export function fameboxRoutes(db: DB): Router {
  const r = Router();
  r.use(requireAuth);

  /** Who is in the frame today, and the people of the days before. Leaves out what this viewer may not see. */
  r.get('/', (req, res) => {
    pickFrame(db);
    const rows = db.prepare(`SELECT day, post_id FROM famebox WHERE day <= ? ORDER BY day DESC LIMIT ${PAST + 1}`).all(dayOf(Date.now())) as { day: string; post_id: number }[];
    const posts = new Map(
      loadPosts(db, me(req), `p.id IN (SELECT value FROM json_each(?2)) AND ${CAN_SEE_POST}`, [JSON.stringify(rows.map((x) => x.post_id))], PAST + 1).map((p) => [p.id, p]),
    );
    const today = dayOf(Date.now());
    const frames = rows.flatMap(({ day, post_id }) => (posts.has(post_id) ? [{ day, post: posts.get(post_id)! }] : []));
    const frame = frames.find((f) => f.day === today);
    const count = (column: 'followee_id' | 'follower_id') =>
      (db.prepare(`SELECT COUNT(*) n FROM follows WHERE ${column} = (SELECT author_id FROM posts WHERE id = ?)`).get(frame!.post.id) as { n: number }).n;
    res.json({
      day: today,
      frame: frame ? { ...frame, followers: count('followee_id'), following: count('follower_id') } : null,
      past: frames.filter((f) => f.day !== today),
    });
  });

  return r;
}
