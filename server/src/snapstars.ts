import { sqlTime } from './awards.ts';
import { tx, type DB } from './db.ts';
import { adultBornBy } from './lib.ts';

const DAY_MS = 24 * 60 * 60_000;
const ACTIVE_DAYS = 30;
/** So nobody gets there with accounts made for it. */
const ACCOUNT_DAYS = 7;
/** The best 1% of the people who take part are SnapStars, but never fewer than 3 or more than 1,000. */
const SHARE = 0.01;
const FEWEST = 3;
const MOST = 1000;

/**
 * SnapStars: the people with the most followers and activity. Points: 1 for each follower, and for the last
 * 30 days 2 for each like, 2 for each comment, 1 for every 10 people who saw a post, and 5 for each post.
 * Only public accounts of adults who posted in that time take part, no accounts younger than a week,
 * and nobody with an open report against them.
 * A person's place is kept in users.star_rank, so showing the badge costs nothing.
 */
export function rankStars(db: DB, now = Date.now()) {
  const rows = db
    .prepare(
      `WITH recent AS (SELECT id, author_id FROM posts WHERE created_at >= ?1 AND archived_at IS NULL),
       points AS (
         SELECT author_id id, 5 * COUNT(*) n FROM recent GROUP BY author_id
         UNION ALL SELECT p.author_id, 2 * COUNT(*) FROM recent p JOIN post_reactions r ON r.post_id = p.id AND r.value = 1 AND r.user_id != p.author_id GROUP BY p.author_id
         UNION ALL SELECT p.author_id, 2 * COUNT(*) FROM recent p JOIN comments c ON c.post_id = p.id AND c.author_id != p.author_id GROUP BY p.author_id
         UNION ALL SELECT p.author_id, COUNT(*) / 10 FROM recent p JOIN post_viewers v ON v.post_id = p.id GROUP BY p.author_id
         UNION ALL SELECT followee_id, COUNT(*) FROM follows GROUP BY followee_id)
       SELECT u.id FROM points s JOIN users u ON u.id = s.id
       WHERE u.id IN (SELECT author_id FROM recent) AND u.id IN (SELECT followee_id FROM follows)
         AND u.verified = 1 AND u.is_private = 0 AND u.dob <= ${adultBornBy('?2')} AND u.created_at <= ?3
         AND (u.suspended_until IS NULL OR u.suspended_until <= ?2)
         AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status = 'open' AND r.gone = 0)
       GROUP BY u.id ORDER BY SUM(s.n) DESC, u.id`,
    )
    .all(sqlTime(now - ACTIVE_DAYS * DAY_MS), sqlTime(now), sqlTime(now - ACCOUNT_DAYS * DAY_MS)) as { id: number }[];
  const stars = rows.slice(0, Math.min(MOST, Math.max(FEWEST, Math.ceil(rows.length * SHARE)))).map((r) => r.id);
  const before = new Map((db.prepare('SELECT id, star_rank FROM users WHERE star_rank IS NOT NULL').all() as { id: number; star_rank: number }[]).map((r) => [r.id, r.star_rank]));

  tx(db, () => {
    const setRank = db.prepare('UPDATE users SET star_rank = ? WHERE id = ?');
    // Told once a month at most, even if somebody keeps moving in and out of the list.
    const tell = db.prepare(
      `INSERT INTO notifications (user_id, actor_id, type) SELECT ?1, ?1, 'snapstar'
       WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = ?1 AND type = 'snapstar' AND created_at >= ?2)`,
    );
    stars.forEach((id, i) => {
      if (before.get(id) !== i + 1) setRank.run(i + 1, id);
      if (!before.has(id)) tell.run(id, sqlTime(now - 30 * DAY_MS));
      before.delete(id);
    });
    for (const id of before.keys()) setRank.run(null, id);
  });
}
