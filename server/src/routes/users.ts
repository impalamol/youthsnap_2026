import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from '../db.ts';
import { HttpError, isBlockedBetween, me, notify, requireAuth } from '../lib.ts';
import { ACTIVITY_STATUSES, NOT_BLOCKED, authorView, loadPosts, profileView, selfView, type UserRow } from '../views.ts';

const updateSchema = z.object({
  nickname: z.string().trim().max(40).nullable().optional(),
  nativeName: z.string().trim().max(60).nullable().optional(),
  bio: z.string().trim().max(300).nullable().optional(),
  avatarUrl: z.string().max(500).nullable().optional(),
  activityStatus: z.enum(ACTIVITY_STATUSES).optional(),
});

export function userRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const getMe = (req: Request) => db.prepare('SELECT * FROM users WHERE id = ?').get(me(req)) as unknown as UserRow;

  const findUser = (req: Request) => {
    const user = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(String(req.params.snapname)) as
      | UserRow
      | undefined;
    if (!user || isBlockedBetween(db, me(req), user.id)) throw new HttpError(404, 'User not found.');
    return user;
  };

  r.get('/me', (req, res) => res.json({ user: selfView(getMe(req)) }));

  r.patch('/me', (req, res) => {
    const input = updateSchema.parse(req.body);
    const columns: Record<string, string | null | undefined> = {
      nickname: input.nickname,
      native_name: input.nativeName,
      bio: input.bio,
      avatar_url: input.avatarUrl,
      activity_status: input.activityStatus,
    };
    const entries = Object.entries(columns).filter(([, v]) => v !== undefined) as [string, string | null][];
    if (entries.length) {
      db.prepare(`UPDATE users SET ${entries.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
        ...entries.map(([, v]) => v || null),
        me(req),
      );
    }
    res.json({ user: selfView(getMe(req)) });
  });

  /** People to follow: not followed yet, not blocked, most-followed first. */
  r.get('/suggestions', (req, res) => {
    const rows = db
      .prepare(
        `SELECT u.* FROM users u
         WHERE u.id != ?1 AND u.verified = 1
           AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         ORDER BY (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) DESC, u.id DESC
         LIMIT 10`,
      )
      .all(me(req)) as unknown as UserRow[];
    res.json({ users: rows.map(authorView) });
  });

  r.get('/:snapname', (req, res) => res.json({ user: profileView(db, findUser(req), me(req)) }));

  r.get('/:snapname/posts', (req, res) => {
    const user = findUser(req);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    res.json({ posts: loadPosts(db, me(req), `p.author_id = ?2 AND p.id < ?3 AND ${NOT_BLOCKED}`, [user.id, before]) });
  });

  r.post('/:snapname/follow', (req, res) => {
    const user = findUser(req);
    if (user.id === me(req)) throw new HttpError(400, "You can't follow yourself.");
    const { changes } = db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').run(me(req), user.id);
    if (changes) notify(db, user.id, me(req), 'follow');
    res.json({ user: profileView(db, user, me(req)) });
  });

  r.delete('/:snapname/follow', (req, res) => {
    const user = findUser(req);
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(me(req), user.id);
    res.json({ user: profileView(db, user, me(req)) });
  });

  r.post('/:snapname/block', (req, res) => {
    const user = findUser(req);
    if (user.id === me(req)) throw new HttpError(400, "You can't block yourself.");
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(me(req), user.id);
    db.prepare('DELETE FROM follows WHERE (follower_id = ?1 AND followee_id = ?2) OR (follower_id = ?2 AND followee_id = ?1)').run(
      me(req),
      user.id,
    );
    res.json({ blocked: true });
  });

  r.delete('/:snapname/block', (req, res) => {
    db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = (SELECT id FROM users WHERE snapname = ?)').run(
      me(req),
      String(req.params.snapname),
    );
    res.json({ blocked: false });
  });

  return r;
}
