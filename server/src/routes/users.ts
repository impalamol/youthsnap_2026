import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { ageOn, NOTIFICATION_GROUP_NAMES, HttpError, UPLOAD_PATH, containsWord, isBlockedBetween, me, notify, requireAuth, verifyPassword } from '../lib.ts';
import { Limiter } from '../limits.ts';
import { TAG_PERMISSIONS } from '../tags.ts';
import { BUDDY_IDS, buddyState, removeBuddy } from './buddies.ts';
import { messagingBlockReason } from './messages.ts';
import { ACTIVITY_STATUSES, MOODS, CAN_SEE_POST, authorView, canSeeAccount, loadPosts, profileView, selfView, type UserRow } from '../views.ts';
import { balanceOf } from '../wallet.ts';

const updateSchema = z.object({
  nickname: z.string().trim().max(40).nullable().optional(),
  nativeName: z.string().trim().max(60).nullable().optional(),
  gender: z.enum(['female', 'male']).nullable().optional(),
  bio: z.string().trim().max(150, 'Your bio can have up to 150 characters.').nullable().optional(),
  avatarUrl: z.string().max(500).regex(UPLOAD_PATH).nullable().optional(),
  activityStatus: z.enum(ACTIVITY_STATUSES).optional(),
  /** Null takes it away. */
  mood: z.enum(MOODS).nullable().optional(),
  isPrivate: z.boolean().optional(),
  coverUrls: z.array(z.string().max(500).regex(UPLOAD_PATH)).max(4, 'You can use up to 4 cover photos.').optional(),
  /** Who is told about a new profile or cover photo. */
  photoNotice: z.enum(['followers', 'buddies', 'nobody']).default('nobody'),
  /** The nickname question was answered or skipped. */
  nicknameAsked: z.literal(true).optional(),
  tagPermission: z.enum(TAG_PERMISSIONS).optional(),
  /** Groups of notifications to stop. */
  muted: z.array(z.enum(NOTIFICATION_GROUP_NAMES)).max(NOTIFICATION_GROUP_NAMES.length).optional(),
  hiddenWords: z.array(z.string().trim().min(1).max(40)).max(100, 'You can hide up to 100 words.').optional(),
});

const optional = <T extends z.ZodType>(schema: T) => z.union([z.literal(''), schema]).default('');
const professionalSchema = z.object({
  type: z.enum(['creator', 'business']),
  category: z.string().trim().min(2, 'Say what you do.').max(40),
  email: optional(z.email('Enter a valid email address.').max(200)),
  phone: optional(z.string().trim().regex(/^\+?[0-9 -]{8,16}$/, 'Enter a valid phone number.')),
  website: optional(z.url({ protocol: /^https?$/, error: 'Enter a link that starts with http:// or https://.' }).max(300)),
});

/** Every column that holds an uploaded file: table, column, and the owner's id column (or a way to reach it). */
const UPLOAD_COLUMNS = [
  ['users', 'avatar_url', 'id = ?'],
  ['posts', 'media_url', 'author_id = ?'],
  ['post_photos', 'url', 'post_id IN (SELECT id FROM posts WHERE author_id = ?)'],
  ['stories', 'media_url', 'author_id = ?'],
  ['challenges', 'media_url', 'author_id = ?'],
  ['contest_photos', 'url', 'entry_id IN (SELECT id FROM contest_entries WHERE author_id = ?)'],
  ['messages', 'media_url', 'sender_id = ?'],
  ['famebox', 'cutout_url', 'user_id = ?'],
] as const;

export function userRoutes(db: DB, uploadDir: string) {
  const r = Router();
  const deleteTries = new Limiter(10, 15 * 60_000);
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
    buddy: buddyState(db, me(req), user.id),
    canMessage: user.id !== me(req) && messagingBlockReason(db, getMe(req), user) === null,
  });

  r.get('/me', (req, res) => res.json({ user: selfView(getMe(req)) }));

  r.put('/me/professional', (req, res) => {
    const input = professionalSchema.parse(req.body);
    const user = getMe(req);
    if (ageOn(user.dob) < 18) throw new HttpError(403, 'Professional accounts are for people aged 18 and over.');
    if (user.is_private) throw new HttpError(400, 'Professional accounts are public. Turn off the private account first.');
    db.prepare('UPDATE users SET professional = ? WHERE id = ?').run(JSON.stringify(input), user.id);
    res.json({ user: selfView(getMe(req)) });
  });

  /** Back to a personal account; the contact details are removed. */
  r.delete('/me/professional', (req, res) => {
    db.prepare('UPDATE users SET professional = NULL WHERE id = ?').run(me(req));
    res.json({ user: selfView(getMe(req)) });
  });

  r.patch('/me', (req, res) => {
    const input = updateSchema.parse(req.body);
    const before = getMe(req);
    if (input.isPrivate && before.professional) throw new HttpError(400, 'Professional accounts are public. Switch to a personal account first.');
    const columns: Record<string, string | null | undefined> = {
      nickname: input.nickname,
      native_name: input.nativeName,
      bio: input.bio,
      gender: input.gender,
      avatar_url: input.avatarUrl,
      activity_status: input.activityStatus,
      mood: input.mood,
      tag_permission: input.tagPermission,
      muted: input.muted && JSON.stringify([...new Set(input.muted)]),
      cover_urls: input.coverUrls && JSON.stringify(input.coverUrls),
    };
    const entries = Object.entries(columns).filter(([, v]) => v !== undefined) as [string, string | null][];
    if (entries.length) {
      db.prepare(`UPDATE users SET ${entries.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
        ...entries.map(([, v]) => v || null),
        me(req),
      );
    }
    const oldCovers = JSON.parse(before.cover_urls) as string[];
    const newPhoto = (!!input.avatarUrl && input.avatarUrl !== before.avatar_url) || !!input.coverUrls?.some((url) => !oldCovers.includes(url));
    if (newPhoto && input.photoNotice !== 'nobody') {
      const people = input.photoNotice === 'buddies' ? BUDDY_IDS : 'SELECT follower_id FROM follows WHERE followee_id = ?1';
      tx(db, () => {
        // Only the latest photo change is worth telling, so several in a row don't pile up.
        db.prepare("DELETE FROM notifications WHERE actor_id = ? AND type = 'photo_update'").run(before.id);
        db.prepare(`INSERT INTO notifications (user_id, actor_id, type) SELECT u.id, ?1, 'photo_update' FROM users u WHERE u.id IN (${people})
          AND NOT EXISTS (SELECT 1 FROM json_each(u.muted) WHERE value = 'photos')`).run(before.id);
      });
    }
    if (input.isPrivate !== undefined) {
      tx(db, () => {
        db.prepare('UPDATE users SET is_private = ?1, star_rank = CASE WHEN ?1 = 1 THEN NULL ELSE star_rank END WHERE id = ?2').run(input.isPrivate ? 1 : 0, me(req));
        // Going public accepts everyone who was waiting.
        if (!input.isPrivate) for (const user of requesters(req)) acceptRequest(user.id, me(req));
      });
    }
    if (input.nicknameAsked) db.prepare('UPDATE users SET nickname_asked = 1 WHERE id = ?').run(me(req));
    if (input.hiddenWords) {
      const words = [...new Set(input.hiddenWords.map((w) => w.toLowerCase()))];
      tx(db, () => {
        db.prepare('UPDATE users SET hidden_words = ? WHERE id = ?').run(JSON.stringify(words), me(req));
        // Apply the new list to the comments already there.
        const comments = db
          .prepare('SELECT c.id, c.body, c.hidden FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.author_id = ?1 AND c.author_id != ?1')
          .all(me(req)) as { id: number; body: string; hidden: number }[];
        const update = db.prepare('UPDATE comments SET hidden = ? WHERE id = ?');
        for (const c of comments) {
          const hidden = containsWord(c.body, words) ? 1 : 0;
          if (hidden !== c.hidden) update.run(hidden, c.id);
        }
      });
    }
    if (input.mood !== undefined) db.prepare('UPDATE users SET mood_at = ? WHERE id = ?').run(Date.now(), me(req));
    res.json({ user: selfView(getMe(req)) });
  });

  /** Deletes the account and everything in it, for good. Asks for the password again. */
  r.post('/me/delete', (req, res) => {
    const { password, giveUpBalance } = z
      .object({ password: z.string().min(1, 'Enter your password.'), /** The paise the person was shown and agreed to lose. */ giveUpBalance: z.number().int().optional() })
      .parse(req.body);
    deleteTries.check(String(me(req)));
    if (!verifyPassword(password, getMe(req).password_hash)) {
      deleteTries.add(String(me(req)));
      throw new HttpError(400, 'Wrong password.');
    }
    if (db.prepare("SELECT 1 FROM withdrawals WHERE user_id = ? AND status = 'pending'").get(me(req))) throw new HttpError(409, 'Your withdrawal is still on its way. You can delete your account once it has arrived.');
    if (db.prepare("SELECT 1 FROM withdrawals WHERE claimed_by = ? AND status = 'pending'").get(me(req))) throw new HttpError(409, 'You are paying a withdrawal. Settle it or let it go first.');
    const balance = balanceOf(db, me(req));
    if (balance > 0 && giveUpBalance !== balance) {
      throw new HttpError(409, `You still have ₹${(balance / 100).toLocaleString('en-IN')} in your earnings. Withdraw it first, or confirm that you give it up.`);
    }
    const files = new Set<string>(JSON.parse(getMe(req).cover_urls) as string[]);
    for (const [table, column, owner] of UPLOAD_COLUMNS) {
      const rows = db.prepare(`SELECT ${column} url FROM ${table} WHERE ${owner} AND ${column} IS NOT NULL`).all(me(req)) as { url: string }[];
      for (const { url } of rows) files.add(url);
    }
    tx(db, () => {
      // A chat needs both people, so it goes for the other person too.
      db.prepare('DELETE FROM conversations WHERE id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?)').run(me(req));
      db.prepare('DELETE FROM users WHERE id = ?').run(me(req));
    });
    for (const url of files) {
      // Someone else's post can point at the same file, so only unused files are removed.
      const used =
        UPLOAD_COLUMNS.some(([table, column]) => db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`).get(url)) ||
        db.prepare('SELECT 1 FROM users, json_each(users.cover_urls) c WHERE c.value = ? LIMIT 1').get(url);
      if (!used && UPLOAD_PATH.test(url)) rmSync(join(uploadDir, basename(url)), { force: true });
    }
    res.status(204).end();
  });

  r.get('/me/blocked', (req, res) => {
    const rows = db
      .prepare('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.rowid DESC LIMIT 500')
      .all(me(req)) as unknown as UserRow[];
    res.json({ users: rows.map(authorView) });
  });

  /** Whom I follow, with their gender: the colours of the hearts beside their names. */
  r.get('/me/hearts', (req, res) => {
    const rows = db
      .prepare('SELECT u.snapname, u.gender FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ?')
      .all(me(req)) as Pick<UserRow, 'snapname' | 'gender'>[];
    res.json({ hearts: Object.fromEntries(rows.map((x) => [x.snapname, x.gender])) });
  });

  r.get('/me/follow-requests', (req, res) => res.json({ users: requesters(req).map(authorView) }));

  /** People to follow: not followed yet, not blocked, most-followed first. */
  /** Up to four SnapStars, a different few each time, then the people with the most followers. */
  r.get('/suggestions', (req, res) => {
    const pick = (where: string, order: string, limit: number) =>
      db
        .prepare(
          `SELECT u.* FROM users u
           WHERE u.id != ?1 AND u.verified = 1 AND ${where}
             AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
             AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
           ORDER BY ${order} LIMIT ${limit}`,
        )
        .all(me(req)) as unknown as UserRow[];
    const stars = pick('u.star_rank IS NOT NULL AND u.is_private = 0', 'random()', 4);
    const others = pick('u.star_rank IS NULL', '(SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) DESC, u.id DESC', 10 - stars.length);
    res.json({ users: [...stars, ...others].map(authorView) });
  });

  r.get('/:snapname', (req, res) => res.json({ user: fullProfile(req, findUser(req)) }));

  r.get('/:snapname/posts', (req, res) => {
    const user = findUser(req);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    // ?media=tagged → posts by others where this person is publicly tagged.
    if (req.query.media === 'tagged') {
      const where = `p.id IN (SELECT post_id FROM post_tags WHERE user_id = ?2 AND is_private = 0) AND p.id < ?3 AND ${CAN_SEE_POST}`;
      return void res.json({ posts: canSeeAccount(db, me(req), user) ? loadPosts(db, me(req), where, [user.id, before], 30) : [] });
    }
    // ?media=reshared → what this person reshared, latest reshare first.
    if (req.query.media === 'reshared') {
      if (!canSeeAccount(db, me(req), user)) return void res.json({ posts: [] });
      const ids = (
        db
          .prepare(
            `SELECT p.id FROM reshares x JOIN posts p ON p.id = x.post_id
             WHERE x.user_id = ?2 AND ${CAN_SEE_POST}
               AND (?3 IS NULL OR x.rowid < COALESCE((SELECT rowid FROM reshares WHERE user_id = ?2 AND post_id = ?3), 0))
             ORDER BY x.rowid DESC LIMIT 30`,
          )
          .all(me(req), user.id, req.query.before ? before : null) as { id: number }[]
      ).map((x) => x.id);
      const posts = loadPosts(db, me(req), `p.id IN (SELECT value FROM json_each(?2)) AND ${CAN_SEE_POST}`, [JSON.stringify(ids)], 30);
      return void res.json({ posts: posts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) });
    }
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

  r.put('/:snapname/mute', (req, res) => {
    const user = findUser(req);
    if (user.id === me(req)) throw new HttpError(400, "You can't mute yourself.");
    db.prepare('INSERT OR IGNORE INTO mutes (user_id, muted_id) VALUES (?, ?)').run(me(req), user.id);
    res.json({ user: fullProfile(req, user) });
  });

  r.delete('/:snapname/mute', (req, res) => {
    const user = findUser(req);
    db.prepare('DELETE FROM mutes WHERE user_id = ? AND muted_id = ?').run(me(req), user.id);
    res.json({ user: fullProfile(req, user) });
  });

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
    removeBuddy(db, me(req), user.id);
    // Neither stays in the other's meetings.
    db.prepare(
      `DELETE FROM reminder_people WHERE (user_id = ?1 AND reminder_id IN (SELECT id FROM reminders WHERE owner_id = ?2))
         OR (user_id = ?2 AND reminder_id IN (SELECT id FROM reminders WHERE owner_id = ?1))`,
    ).run(me(req), user.id);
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
