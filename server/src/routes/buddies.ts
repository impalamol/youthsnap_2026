import { Router, type Request } from 'express';
import { tx, type DB } from '../db.ts';
import { HttpError, me, notify, requireAuth } from '../lib.ts';
import { authorView, type UserRow } from '../views.ts';
import { messagingBlockReason } from './messages.ts';

const MAX_BUDDIES = 200;

export type BuddyState = 'none' | 'sent' | 'received' | 'buddies';

/** Where the viewer and another person stand. */
export function buddyState(db: DB, viewerId: number, otherId: number): BuddyState {
  const row = db
    .prepare('SELECT requester_id, accepted FROM buddies WHERE (requester_id = ?1 AND target_id = ?2) OR (requester_id = ?2 AND target_id = ?1)')
    .get(viewerId, otherId) as { requester_id: number; accepted: number } | undefined;
  if (!row) return 'none';
  return row.accepted ? 'buddies' : row.requester_id === viewerId ? 'sent' : 'received';
}

/** Ends a friendship or a request, in either direction. */
export function removeBuddy(db: DB, a: number, b: number) {
  db.prepare('DELETE FROM buddies WHERE (requester_id = ?1 AND target_id = ?2) OR (requester_id = ?2 AND target_id = ?1)').run(a, b);
  db.prepare("DELETE FROM notifications WHERE type = 'buddy_request' AND ((user_id = ?1 AND actor_id = ?2) OR (user_id = ?2 AND actor_id = ?1))").run(a, b);
}

/** Ids of a person's Best Buddies. Binds the person as ?1. */
export const BUDDY_IDS = `SELECT target_id FROM buddies WHERE requester_id = ?1 AND accepted = 1
  UNION SELECT requester_id FROM buddies WHERE target_id = ?1 AND accepted = 1`;

/** Best Buddies: close friends who both said yes. */
export function buddyRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const list = (sql: string, id: number) => (db.prepare(`SELECT u.* FROM users u WHERE u.id IN (${sql}) ORDER BY u.first_name, u.id`).all(id) as unknown as UserRow[]).map(authorView);

  r.get('/', (req, res) =>
    res.json({
      buddies: list(BUDDY_IDS, me(req)),
      received: list('SELECT requester_id FROM buddies WHERE target_id = ?1 AND accepted = 0', me(req)),
      sent: list('SELECT target_id FROM buddies WHERE requester_id = ?1 AND accepted = 0', me(req)),
    }),
  );

  const find = (req: Request) => {
    const user = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(String(req.params.snapname)) as UserRow | undefined;
    if (!user) throw new HttpError(404, 'User not found.');
    return user;
  };

  /** Asks someone to be a Best Buddy, or accepts if they already asked. */
  r.post('/:snapname', (req, res) => {
    const other = find(req);
    const self = db.prepare('SELECT * FROM users WHERE id = ?').get(me(req)) as unknown as UserRow;
    // A request reaches the person directly, so it follows the messaging rules (blocks, teen safety).
    if (messagingBlockReason(db, self, other) !== null) throw new HttpError(403, `You can’t add @${other.snapname} as a Best Buddy.`);
    const state = buddyState(db, self.id, other.id);
    if (state === 'none' || state === 'received') {
      const { n } = db.prepare('SELECT COUNT(*) n FROM buddies WHERE requester_id = ?1 OR (target_id = ?1 AND accepted = 1)').get(self.id) as { n: number };
      if (n >= MAX_BUDDIES) throw new HttpError(400, `You can have up to ${MAX_BUDDIES} Best Buddies.`);
      tx(db, () => {
        if (state === 'none') {
          db.prepare('INSERT INTO buddies (requester_id, target_id) VALUES (?, ?)').run(self.id, other.id);
          notify(db, other.id, self.id, 'buddy_request');
        } else {
          db.prepare('UPDATE buddies SET accepted = 1 WHERE requester_id = ? AND target_id = ?').run(other.id, self.id);
          notify(db, other.id, self.id, 'buddy_accepted');
        }
      });
    }
    res.json({ state: buddyState(db, self.id, other.id) });
  });

  /** Removes a Best Buddy, takes back a request or declines one. The other person isn't told. */
  r.delete('/:snapname', (req, res) => {
    removeBuddy(db, me(req), find(req).id);
    res.json({ state: 'none' });
  });

  return r;
}
