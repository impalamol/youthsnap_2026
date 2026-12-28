import { tx, type DB } from './db.ts';

/**
 * Reward badges. When a day, week, month or year ends (Indian time), the post made in it that got the
 * most likes from its author's followers wins. ViralFire goes to the day's post that reached the most
 * people, followers or not. Only public accounts take part, because winners are shown to everyone.
 */
export const AWARD_KINDS = ['year', 'month', 'week', 'day', 'viral'] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];

const DAY_MS = 24 * 60 * 60_000;
export const INDIA_MS = 5.5 * 60 * 60_000;
/** How many ended periods to look back at, in case the server was off when one ended. */
const LOOK_BACK: Record<AwardKind, number> = { day: 7, week: 2, month: 1, year: 1, viral: 7 };

/** The period that ended `back` periods ago (1 = the last full one), named by its first day. */
export function endedPeriod(kind: AwardKind, now: number, back = 1) {
  const d = new Date(now + INDIA_MS); // its UTC fields read as Indian time
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  const startOf = (n: number) => {
    if (kind === 'year') return Date.UTC(y - n, 0, 1);
    if (kind === 'month') return Date.UTC(y, m - n, 1);
    if (kind === 'week') return Date.UTC(y, m, day - ((d.getUTCDay() + 6) % 7) - 7 * n); // weeks start on Monday
    return Date.UTC(y, m, day - n);
  };
  return {
    name: new Date(startOf(back)).toISOString().slice(0, 10),
    start: startOf(back) - INDIA_MS,
    end: startOf(back - 1) - INDIA_MS,
  };
}

/** Epoch ms as the text SQLite's datetime('now') writes. */
export const sqlTime = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

/**
 * People who saw a post plus people who sent it to someone, without its author. Each person counts
 * once for each. Binds the time range as ?1 (from) and ?2 (before).
 */
export const REACH = `
  SELECT post_id, viewer_id person FROM post_viewers WHERE viewed_at >= ?1 AND viewed_at < ?2
  UNION ALL
  SELECT * FROM (SELECT DISTINCT m.post_id, m.sender_id FROM messages m JOIN posts s ON s.id = m.post_id
    WHERE m.sender_id != s.author_id AND m.created_at >= ?1 AND m.created_at < ?2)`;

const TAKES_PART = `p.created_at >= ?1 AND p.created_at < ?2 AND p.archived_at IS NULL
  AND EXISTS (SELECT 1 FROM users u WHERE u.id = p.author_id AND u.is_private = 0)`;

// CROSS JOIN keeps SQLite to this order: measured, its own choice was up to 600 times slower.
export const WINNER: Record<'likes' | 'viral', string> = {
  likes: `SELECT p.id, p.author_id, COUNT(*) score FROM posts p
    CROSS JOIN post_reactions r ON r.post_id = p.id AND r.value = 1 AND r.created_at < ?2
    CROSS JOIN follows f ON f.followee_id = p.author_id AND f.follower_id = r.user_id
    WHERE ${TAKES_PART} GROUP BY p.id ORDER BY score DESC, p.id LIMIT 1`,
  viral: `SELECT p.id, p.author_id, COUNT(*) score FROM (${REACH}) x CROSS JOIN posts p ON p.id = x.post_id
    WHERE ${TAKES_PART} GROUP BY p.id ORDER BY score DESC, p.id LIMIT 1`,
};

/** Decides every ended period that has no result yet. Safe to run as often as you like. */
export function grantAwards(db: DB, now = Date.now()) {
  for (const kind of AWARD_KINDS) {
    for (let back = LOOK_BACK[kind]; back >= 1; back--) {
      const { name, start, end } = endedPeriod(kind, now, back);
      if (db.prepare('SELECT 1 FROM awards WHERE kind = ? AND period = ?').get(kind, name)) continue;
      const winner = db.prepare(WINNER[kind === 'viral' ? 'viral' : 'likes']).get(sqlTime(start), sqlTime(end)) as
        | { id: number; author_id: number; score: number }
        | undefined;
      tx(db, () => {
        // A period nobody won is stored too, so it isn't worked out again.
        db.prepare('INSERT INTO awards (kind, period, post_id, score) VALUES (?, ?, ?, ?)').run(kind, name, winner?.id ?? null, winner?.score ?? 0);
        if (winner) {
          db.prepare('INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?1, ?1, ?2, ?3)').run(winner.author_id, `award_${kind}`, winner.id);
        }
      });
    }
  }
}
