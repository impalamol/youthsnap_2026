import { Router } from 'express';
import { INDIA_MS, sqlTime } from '../awards.ts';
import { tx, type DB } from '../db.ts';
import { me, requireAuth } from '../lib.ts';
import { CAN_SEE_POST, authorView, loadPosts, type UserRow } from '../views.ts';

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
/** Their most liked and most viewed photos and videos, shown below them. */
const BEST = 6;

const dayOf = (ms: number) => new Date(ms + INDIA_MS).toISOString().slice(0, 10);

const MEDIA = `p.kind IN ('photo', 'video') AND p.archived_at IS NULL AND p.created_at >= ?1
  AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'post' AND r.target_id = p.id AND r.status = 'open' AND r.gone = 0)`;

/**
 * FameBox puts one person a day in front of everyone, to help them grow: a random one of the people with good
 * activity. Only public accounts of adults take part, and nobody with an open report against them.
 */
export function pickFrame(db: DB, now = Date.now()) {
  const day = dayOf(now);
  const isChosen = () => {
    const row = db
      .prepare('SELECT u.is_private = 0 AND (u.suspended_until IS NULL OR u.suspended_until <= ?2) ok FROM famebox b JOIN users u ON u.id = b.user_id WHERE b.day = ?1')
      .get(day, sqlTime(now)) as { ok: number } | undefined;
    return !!row?.ok;
  };
  if (isChosen()) return;
  const mediaSince = sqlTime(now - MEDIA_DAYS * DAY_MS);
  const person = db
    .prepare(
      `WITH drawn AS (
         SELECT u.id FROM users u
         WHERE u.id IN (SELECT p.author_id FROM posts p WHERE ${MEDIA})
           AND u.id IN (SELECT author_id FROM posts WHERE created_at >= ?2)
           AND u.is_private = 0 AND (u.suspended_until IS NULL OR u.suspended_until <= ?5) AND u.dob <= date(?3, '-18 years')
           AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status = 'open' AND r.gone = 0)
           AND u.id NOT IN (SELECT user_id FROM famebox WHERE day > ?4)
           AND (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) < ${KNOWN_FOLLOWERS}
         ORDER BY random() LIMIT ${DRAW})
       SELECT d.id FROM drawn d
       ORDER BY 3 * (SELECT COUNT(*) FROM posts WHERE author_id = d.id AND created_at >= ?2)
         + (SELECT COUNT(*) FROM comments WHERE author_id = d.id AND created_at >= ?2)
         + (SELECT COUNT(*) FROM post_reactions WHERE user_id = d.id AND value = 1 AND created_at >= ?2) >= ${GOOD_ACTIVITY} DESC,
         -- The frame shows their profile picture, so people who have one go first.
         (SELECT avatar_url FROM users WHERE id = d.id) IS NOT NULL DESC, random() LIMIT 1`,
    )
    .get(mediaSince, sqlTime(now - ACTIVE_DAYS * DAY_MS), day, dayOf(now - REST_DAYS * DAY_MS), sqlTime(now)) as { id: number } | undefined;
  // Kept with the day: the post that made them take part.
  const winner =
    person &&
    (db
      .prepare(
        `SELECT p.id, p.author_id FROM posts p WHERE p.author_id = ?2 AND ${MEDIA}
         ORDER BY p.kind = 'video' DESC, (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1) DESC, p.id DESC LIMIT 1`,
      )
      .get(mediaSince, person.id) as { id: number; author_id: number });
  // Nobody (else) yet: asked again later in the day.
  if (!winner) return;
  tx(db, () => {
    // The background thread and a visitor can come here at the same moment: the first one counts.
    if (isChosen()) return;
    db.prepare('INSERT OR REPLACE INTO famebox (day, user_id, post_id) VALUES (?, ?, ?)').run(day, winner.author_id, winner.id);
    db.prepare("INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?1, ?1, 'famebox', ?2)").run(winner.author_id, winner.id);
  });
}

export function fameboxRoutes(db: DB): Router {
  const r = Router();
  r.use(requireAuth);
  /** When nobody can be chosen, looking again for every visitor would slow everyone down. */
  let lookAgainAt = 0;

  /** Who is in the frame today, and the people of the days before. Leaves out what this viewer may not see. */
  r.get('/', (req, res) => {
    const started = Date.now();
    if (started >= lookAgainAt) {
      pickFrame(db);
      if (Date.now() - started > 50) lookAgainAt = Date.now() + 60_000;
    }
    const today = dayOf(Date.now());
    const rows = db
      .prepare(
        `SELECT u.*, b.day, CASE WHEN b.cutout_from = u.avatar_url THEN b.cutout_url END cutout FROM famebox b JOIN users u ON u.id = b.user_id
         WHERE b.day <= ?2 AND u.is_private = 0 AND (u.suspended_until IS NULL OR u.suspended_until <= datetime('now'))
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         ORDER BY b.day DESC LIMIT ${PAST + 1}`,
      )
      .all(me(req), today) as unknown as (UserRow & { day: string; cutout: string | null })[];
    const best = db.prepare(
      `SELECT p.id FROM posts p WHERE p.author_id = ?2 AND p.kind IN ('photo', 'video') AND ${CAN_SEE_POST}
       ORDER BY 2 * (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1)
         + (SELECT COUNT(*) FROM post_viewers v WHERE v.post_id = p.id) DESC, p.id DESC LIMIT ${BEST}`,
    );
    const frames = rows.map((u) => {
      const ids = (best.all(me(req), u.id) as { id: number }[]).map((x) => x.id);
      const posts = loadPosts(db, me(req), 'p.id IN (SELECT value FROM json_each(?2))', [JSON.stringify(ids)], BEST);
      return { day: u.day, user: authorView(u), bio: u.bio, cutout: u.cutout, posts: posts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) };
    });
    res.json({ day: today, frame: frames.find((f) => f.day === today) ?? null, past: frames.filter((f) => f.day !== today) });
  });

  return r;
}
