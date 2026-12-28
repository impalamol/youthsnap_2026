import { INDIA_MS } from './awards.ts';
import type { DB } from './db.ts';

const DAY_MS = 24 * 60 * 60_000;
const WEEK = 7;

/** The date in India, some days ago. */
const day = (ago = 0) => new Date(Date.now() + INDIA_MS - ago * DAY_MS).toISOString().slice(0, 10);

export function countReel(db: DB, userId: number) {
  const { count } = db
    .prepare('INSERT INTO reels_seen (user_id, day) VALUES (?, ?) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count')
    .get(userId, day()) as { count: number };
  // Older days aren't shown anywhere, so they aren't kept.
  if (count === 1) db.prepare('DELETE FROM reels_seen WHERE user_id = ? AND day < ?').run(userId, day(WEEK));
}

export function reelsSeen(db: DB, userId: number) {
  return db
    .prepare('SELECT COALESCE(SUM(CASE WHEN day = ?2 THEN count END), 0) today, COALESCE(SUM(count), 0) week FROM reels_seen WHERE user_id = ?1 AND day > ?3')
    .get(userId, day(), day(WEEK)) as { today: number; week: number };
}
