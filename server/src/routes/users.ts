import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, isBlockedBetween, me, notify, requireAuth } from '../lib.ts';
import { messagingBlockReason } from './messages.ts';
import { ACTIVITY_STATUSES, CAN_SEE_POST, authorView, canSeeAccount, loadPosts, profileView, selfView, type UserRow } from '../views.ts';

const updateSchema = z.object({
  nickname: z.string().trim().max(40).nullable().optional(),
  nativeName: z.string().trim().max(60).nullable().optional(),
  bio: z.string().trim().max(300).nullable().optional(),
  avatarUrl: z.string().max(500).regex(UPLOAD_PATH).nullable().optional(),
  activityStatus: z.enum(ACTIVITY_STATUSES).optional(),
  isPrivate: z.boolean().optional(),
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

  /** People waiting for the signed-in user to accept them, newest first. */
  const requesters = (req: Request) =>
    db
      .prepare(
        `SELECT u.* FROM follow_requests q JOIN users u ON u.id = q.requester_id
         WHERE q.target_id = ? ORDER BY q.created_at DESC, u.id DESC LIMIT 500`,
      )
      .all(me(req)) as unknown as UserRow[];

  /** Removes a request and its notification, so asking again and again doesn't pile up. False if there was none. */
  const clearRequest = (requesterId: number, targetId: number) => {
    db.prepare("DELETE FROM notifications WHERE type = 'follow_request' AND actor_id = ? AND user_id = ?").run(requesterId, targetId);
    return !!db.prepare('DELETE FROM follow_requests WHERE requester_id = ? AND target_id = ?').run(requesterId, targetId).changes;
  };

  const acceptRequest = (requesterId: number, targetId: number) => {
    if (!clearRequest(requesterId, targetId)) throw new HttpError(404, 'This request is no longer waiting.');
    db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').run(requesterId, targetId);
    notify(db, requesterId, targetId, 'follow_accepted');
  };

  /** Profile plus whether the viewer may open a Telepathy chat with this user. */
  const fullProfile = (req: Request, user: UserRow) => ({
    ...profileView(db, user, me(req)),
    canMessage: user.id !== me(req) && messagingBlockReason(db, getMe(req), user) === null,
  });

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
    if (input.isPrivate !== undefined) {
      tx(db, () => {
        db.prepare('UPDATE users SET is_private = ? WHERE id = ?').run(input.isPrivate ? 1 : 0, me(req));
        // Going public accepts everyone who was waiting.
        if (!input.isPrivate) for (const user of requesters(req)) acceptRequest(user.id, me(req));
      });
    }
    res.json({ user: selfView(getMe(req)) });
  });

  r.get('/me/follow-requests', (req, res) => res.json({ users: requesters(req).map(authorView) }));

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

  r.get('/:snapname', (req, res) => res.json({ user: fullProfile(req, findUser(req)) }));

  r.get('/:snapname/posts', (req, res) => {
    const user = findUser(req);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    // ?media=all → photos and videos (profile grid), ?media=video → videos only.
    const media =
      req.query.media === 'all' ? "p.kind IN ('photo', 'video')" : req.query.media === 'video' ? "p.kind = 'video'" : '1';
    const where = `p.author_id = ?2 AND p.id < ?3 AND ${media} AND ${CAN_SEE_POST}`;
    // Pinned posts lead the first page and are left out of the rest.
    const pinned = req.query.before ? [] : loadPosts(db, me(req), `${where} AND p.pinned_at IS NOT NULL`, [user.id, before]);
    res.json({ posts: [...pinned, ...loadPosts(db, me(req), `${where} AND p.pinned_at IS NULL`, [user.id, before], 30)] });
  });

  const people = (req: Request, column: 'follower_id' | 'followee_id', where: 'follower_id' | 'followee_id') => {
    const user = findUser(req);
    if (!canSeeAccount(db, me(req), user)) throw new HttpError(403, 'This account is private.');
    return (
      db
        .prepare(
          `SELECT u.* FROM follows f JOIN users u ON u.id = f.${column} WHERE f.${where} = ?2
             AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
           ORDER BY f.created_at DESC, u.id DESC LIMIT 200`,
        )
        .all(me(req), user.id) as unknown as UserRow[]
    ).map(authorView);
  };
  r.get('/:snapname/followers', (req, res) => res.json({ users: people(req, 'follower_id', 'followee_id') }));
  r.get('/:snapname/following', (req, res) => res.json({ users: people(req, 'followee_id', 'follower_id') }));

  r.post('/:snapname/follow', (req, res) => {
    const user = findUser(req);
    if (user.id === me(req)) throw new HttpError(400, "You can't follow yourself.");
    // Already a follower: visible either way, so nothing to ask for.
    if (canSeeAccount(db, me(req), user)) {
      const { changes } = db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)').run(me(req), user.id);
      if (changes) notify(db, user.id, me(req), 'follow');
    } else {
      const { changes } = db
        .prepare('INSERT OR IGNORE INTO follow_requests (requester_id, target_id) VALUES (?, ?)')
        .run(me(req), user.id);
      if (changes) notify(db, user.id, me(req), 'follow_request');
    }
    res.json({ user: fullProfile(req, user) });
  });

  /** Unfollows, or takes back a follow request. */
  r.delete('/:snapname/follow', (req, res) => {
    const user = findUser(req);
    clearRequest(me(req), user.id);
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(me(req), user.id);
    res.json({ user: fullProfile(req, user) });
  });

  /** :snapname asked to follow the signed-in user. */
  r.post('/:snapname/follow-request', (req, res) => {
    const user = findUser(req);
    tx(db, () => acceptRequest(user.id, me(req)));
    res.json({ user: fullProfile(req, user) });
  });

  r.delete('/:snapname/follow-request', (req, res) => {
    clearRequest(findUser(req).id, me(req)); // declined quietly: the other person isn't told
    res.status(204).end();
  });

  /** Removes :snapname from the signed-in user's followers, without telling them. */
  r.delete('/:snapname/follower', (req, res) => {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(findUser(req).id, me(req));
    res.status(204).end();
  });

  r.post('/:snapname/block', (req, res) => {
    const user = findUser(req);
    if (user.id === me(req)) throw new HttpError(400, "You can't block yourself.");
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(me(req), user.id);
    db.prepare('DELETE FROM follows WHERE (follower_id = ?1 AND followee_id = ?2) OR (follower_id = ?2 AND followee_id = ?1)').run(
      me(req),
      user.id,
    );
    clearRequest(me(req), user.id);
    clearRequest(user.id, me(req));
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
