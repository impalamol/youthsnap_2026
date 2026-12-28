import { Router } from 'express';
import type { DB } from '../db.ts';
import { me, requireAuth } from '../lib.ts';
import { authorView, type UserRow } from '../views.ts';

export function snapstarRoutes(db: DB): Router {
  const r = Router();
  r.use(requireAuth);

  /** The top 50, without people who blocked the viewer or were blocked. */
  r.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT u.*, (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) followers FROM users u
         WHERE u.star_rank IS NOT NULL AND u.is_private = 0
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         ORDER BY u.star_rank LIMIT 50`,
      )
      .all(me(req)) as unknown as (UserRow & { followers: number })[];
    res.json({ stars: rows.map((u) => ({ user: authorView(u), rank: u.star_rank, followers: u.followers })) });
  });

  return r;
}
