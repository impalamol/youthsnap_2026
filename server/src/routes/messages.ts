import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, VOICE_MAX_MS, VOICE_PATH, ageOn, isBlockedBetween, me, requireAuth } from '../lib.ts';
import { authorView, loadPost, type UserRow } from '../views.ts';

const isMinor = (u: Pick<UserRow, 'dob'>) => ageOn(u.dob) < 18;
const follows = (db: DB, follower: number, followee: number) =>
  !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(follower, followee);

/**
 * Whether `a` and `b` may chat. Nobody can message across a block, and a 13–17 year old
 * only chats with people *they* follow, so strangers can't DM minors. The reason isn't told: it would give their age away.
 */
export function messagingBlockReason(db: DB, a: UserRow, b: UserRow): string | null {
  if (a.id === b.id) return "You can't message yourself.";
  if (isBlockedBetween(db, a.id, b.id)) return 'You can’t message this person.';
  if (isMinor(b) && !follows(db, b.id, a.id)) return 'You can’t message this person.';
  if (isMinor(a) && !follows(db, a.id, b.id)) return `Follow @${b.snapname} to message them.`;
  return null;
}

/** Photos and voice messages can't be sent between a teen and an adult, even when they may chat. */
const canSendMedia = (a: UserRow, b: UserRow) => isMinor(a) === isMinor(b);

const sendSchema = z
  .object({
    body: z.string().trim().max(2000).default(''),
    mediaUrl: z.string().max(500).regex(UPLOAD_PATH, 'Upload the photo first.').optional(),
    postId: z.number().int().optional(),
    clientKey: z.string().min(8).max(64).optional(),
    replyTo: z.number().int().optional(),
    /** Length of a voice message; `mediaUrl` is then the recording. */
    voiceMs: z.number().int().min(1).max(VOICE_MAX_MS + 1000, 'Voice messages can be up to 2 minutes.').optional(),
  })
  .refine((m) => m.body || m.mediaUrl || m.postId, 'Write a message first.')
  .refine((m) => !(m.mediaUrl && m.postId), 'Send the photo and the post separately.')
  .refine((m) => (m.voiceMs !== undefined) === VOICE_PATH.test(m.mediaUrl ?? ''), 'That recording can’t be sent.');

/** What the inbox shows for a message without text. */
const PREVIEW: Record<string, string> = { photo: '📷 Photo', voice: '🎤 Voice message', post: '↗️ Shared a post', unsent: 'Message unsent' };

interface MessageRow {
  id: number;
  sender_id: number;
  kind: 'text' | 'photo' | 'post' | 'voice' | 'unsent';
  media_url: string | null;
  duration_ms: number | null;
  post_id: number | null;
  reply_to: number | null;
  body: string;
  created_at: string;
}

const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'] as const;
/** How many of the newest messages the app is told about on every poll, for reactions and unsent messages. */
const RECENT = 50;

const messageView = (db: DB, m: MessageRow, viewerId: number) => {
  // Loaded as the viewer, so a post they may not see (private, archived, deleted) comes out as null.
  const shared = m.post_id ? loadPost(db, viewerId, m.post_id) : undefined;
  const replied = m.reply_to
    ? (db.prepare('SELECT id, sender_id, kind, body FROM messages WHERE id = ?').get(m.reply_to) as unknown as MessageRow | undefined)
    : undefined;
  return {
    id: m.id,
    replyTo: replied ? { id: replied.id, body: (replied.body || (PREVIEW[replied.kind] ?? '')).slice(0, 120), isMine: replied.sender_id === viewerId } : null,
    kind: m.kind,
    body: m.body,
    mediaUrl: m.media_url,
    durationMs: m.duration_ms,
    post: shared
      ? { id: shared.id, kind: shared.kind, title: shared.title, body: shared.body, coverUrl: shared.photos[0]?.url ?? null, author: shared.author }
      : null,
    createdAt: m.created_at,
    isMine: m.sender_id === viewerId,
  };
};

export function messageRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const getUser = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;

  /** The conversation (if the viewer is a member) and the other person in it. */
  const getConversation = (req: Request) => {
    const row = db
      .prepare(
        `SELECT c.id, other.user_id other_id FROM conversations c
         JOIN conversation_members mine ON mine.conversation_id = c.id AND mine.user_id = ?1
         JOIN conversation_members other ON other.conversation_id = c.id AND other.user_id != ?1
         WHERE c.id = ?2`,
      )
      .get(me(req), Number(req.params.id)) as { id: number; other_id: number } | undefined;
    if (!row) throw new HttpError(404, 'Conversation not found.');
    return { id: row.id, other: getUser(row.other_id) };
  };

  const unreadCount = (userId: number, conversationId?: number) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) n FROM messages m
           JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?1
           WHERE m.sender_id != ?1 AND m.id > cm.last_read_id AND (?2 IS NULL OR m.conversation_id = ?2)
             AND m.sender_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)`,
        )
        .get(userId, conversationId ?? null) as { n: number }
    ).n;

  r.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.last_message_at, other.user_id other_id,
           (SELECT body FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) last_body,
           (SELECT kind FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) last_kind,
           (SELECT sender_id FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) last_sender
         FROM conversations c
         JOIN conversation_members mine ON mine.conversation_id = c.id AND mine.user_id = ?1
         JOIN conversation_members other ON other.conversation_id = c.id AND other.user_id != ?1
         WHERE c.last_message_at IS NOT NULL
           AND other.user_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
         ORDER BY c.last_message_at DESC, c.id DESC LIMIT 100`,
      )
      .all(me(req)) as { id: number; last_message_at: string; other_id: number; last_body: string; last_kind: string; last_sender: number }[];
    res.json({
      conversations: rows.map((c) => ({
        id: c.id,
        with: authorView(getUser(c.other_id)),
        lastMessage: { body: c.last_body || (PREVIEW[c.last_kind] ?? ''), isMine: c.last_sender === me(req), createdAt: c.last_message_at },
        unread: unreadCount(me(req), c.id),
      })),
    });
  });

  r.get('/unread', (req, res) => res.json({ unread: unreadCount(me(req)) }));

  /** People the viewer can send a post to: recent chats first, then people they follow. */
  r.get('/contacts', (req, res) => {
    const self = getUser(me(req));
    const rows = db
      .prepare(
        `SELECT u.*, (
           SELECT c.last_message_at FROM conversations c
           JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?1
           JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = u.id) last_at
         FROM users u
         WHERE u.id != ?1 AND u.verified = 1 AND u.id IN (
             SELECT followee_id FROM follows WHERE follower_id = ?1
             UNION SELECT b.user_id FROM conversation_members a JOIN conversation_members b ON b.conversation_id = a.conversation_id WHERE a.user_id = ?1)
           AND (last_at IS NOT NULL OR u.id IN (SELECT followee_id FROM follows WHERE follower_id = ?1))
         ORDER BY last_at DESC NULLS LAST, u.first_name LIMIT 200`,
      )
      .all(me(req)) as unknown as UserRow[];
    res.json({ users: rows.filter((u) => messagingBlockReason(db, self, u) === null).map(authorView) });
  });

  /** Finds or starts the 1-to-1 conversation with a user. */
  r.post('/with/:snapname', (req, res) => {
    const other = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(String(req.params.snapname)) as
      | UserRow
      | undefined;
    if (!other) throw new HttpError(404, 'User not found.');
    const reason = messagingBlockReason(db, getUser(me(req)), other);
    if (reason) throw new HttpError(403, reason);

    const pairKey = [me(req), other.id].sort((a, b) => a - b).join(':');
    const id = tx(db, () => {
      const existing = db.prepare('SELECT id FROM conversations WHERE pair_key = ?').get(pairKey) as { id: number } | undefined;
      if (existing) return existing.id;
      const { lastInsertRowid } = db.prepare('INSERT INTO conversations (pair_key) VALUES (?)').run(pairKey);
      const add = db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)');
      add.run(lastInsertRowid, me(req));
      add.run(lastInsertRowid, other.id);
      return Number(lastInsertRowid);
    });
    res.json({ conversation: { id, with: authorView(other) } });
  });

  /** Latest 50 messages, or only those newer than ?after=<id> (used for polling). Marks them read. */
  r.get('/:id', (req, res) => {
    const c = getConversation(req);
    const after = Number(req.query.after) || 0;
    const rows = (
      after
        ? db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id > ? ORDER BY id LIMIT 200').all(c.id, after)
        : db.prepare('SELECT * FROM (SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 50) ORDER BY id').all(c.id)
    ) as unknown as MessageRow[];
    const latest = rows[rows.length - 1];
    if (latest) {
      db.prepare('UPDATE conversation_members SET last_read_id = MAX(last_read_id, ?) WHERE conversation_id = ? AND user_id = ?').run(
        latest.id,
        c.id,
        me(req),
      );
    }
    const otherRead = db
      .prepare('SELECT last_read_id FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(c.id, c.other.id) as { last_read_id: number };
    res.json({
      conversation: {
        id: c.id,
        with: authorView(c.other),
        canSend: messagingBlockReason(db, getUser(me(req)), c.other) === null,
        canSendMedia: canSendMedia(getUser(me(req)), c.other),
        // Spec: Telepathy shows when the other person has seen your message.
        seenUpTo: otherRead.last_read_id,
      },
      messages: rows.map((m) => messageView(db, m, me(req))),
      recent: recent(c.id, me(req)),
    });
  });

  /** The newest messages, oldest first: their reactions, and whether they were unsent. */
  const recent = (conversationId: number, viewerId: number) =>
    (
      db
        .prepare(
          `SELECT m.id, m.kind = 'unsent' unsent, (SELECT json_group_array(json_object('emoji', x.emoji, 'isMine', x.user_id = ?2)) FROM message_reactions x WHERE x.message_id = m.id) reactions
           FROM messages m WHERE m.conversation_id = ?1 ORDER BY m.id DESC LIMIT ${RECENT}`,
        )
        .all(conversationId, viewerId) as { id: number; unsent: number; reactions: string }[]
    )
      .reverse()
      .map((m) => ({ id: m.id, unsent: !!m.unsent, reactions: (JSON.parse(m.reactions) as { emoji: string; isMine: number }[]).map((x) => ({ emoji: x.emoji, isMine: !!x.isMine })) }));

  const getMessage = (req: Request, conversationId: number) => {
    const message = db.prepare('SELECT * FROM messages WHERE id = ? AND conversation_id = ?').get(Number(req.params.messageId), conversationId) as unknown as
      | MessageRow
      | undefined;
    if (!message || message.kind === 'unsent') throw new HttpError(404, 'This message was unsent.');
    return message;
  };

  /** One reaction per person; null takes it back. */
  r.put('/:id/:messageId/reaction', (req, res) => {
    const c = getConversation(req);
    const { emoji } = z.object({ emoji: z.enum(REACTIONS).nullable() }).parse(req.body);
    const message = getMessage(req, c.id);
    const reason = messagingBlockReason(db, getUser(me(req)), c.other);
    if (reason) throw new HttpError(403, reason);
    if (emoji) db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET emoji = excluded.emoji').run(message.id, me(req), emoji);
    else db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?').run(message.id, me(req));
    res.json({ recent: recent(c.id, me(req)) });
  });

  /** Unsend: the content is gone for both people. The empty row stays, or its id could be given to the next message. */
  r.delete('/:id/:messageId', (req, res) => {
    const c = getConversation(req);
    const message = getMessage(req, c.id);
    if (message.sender_id !== me(req)) throw new HttpError(403, 'You can only unsend your own messages.');
    tx(db, () => {
      db.prepare("UPDATE messages SET kind = 'unsent', body = '', media_url = NULL, post_id = NULL, duration_ms = NULL, reply_to = NULL WHERE id = ?").run(message.id);
      db.prepare('DELETE FROM message_reactions WHERE message_id = ?').run(message.id);
    });
    res.json({ recent: recent(c.id, me(req)) });
  });

  r.post('/:id', (req, res) => {
    const c = getConversation(req);
    const { body, mediaUrl, postId, voiceMs, replyTo, clientKey } = sendSchema.parse(req.body);
    const reason = messagingBlockReason(db, getUser(me(req)), c.other);
    if (reason) throw new HttpError(403, reason);
    // Sent again after a lost answer.
    const sent = clientKey && (db.prepare('SELECT * FROM messages WHERE sender_id = ? AND client_key = ? AND conversation_id = ?').get(me(req), clientKey, c.id) as unknown as MessageRow | undefined);
    if (sent) return void res.status(201).json({ message: messageView(db, sent, me(req)) });
    if (mediaUrl && !canSendMedia(getUser(me(req)), c.other)) {
      throw new HttpError(403, 'Photos and voice messages can’t be sent between teen and adult accounts.');
    }
    if (postId) {
      const shared = loadPost(db, me(req), postId);
      if (!shared) throw new HttpError(404, 'Post not found.');
      if (!shared.controls.share && !shared.isAuthor) throw new HttpError(400, 'Sharing is turned off for this post.');
    }
    if (replyTo && !db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ? AND kind != ?').get(replyTo, c.id, 'unsent')) {
      throw new HttpError(400, 'The message you replied to was unsent.');
    }
    const kind = postId ? 'post' : voiceMs ? 'voice' : mediaUrl ? 'photo' : 'text';
    const message = tx(db, () => {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO messages (conversation_id, sender_id, body, kind, media_url, post_id, duration_ms, reply_to, client_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(c.id, me(req), body, kind, mediaUrl ?? null, postId ?? null, voiceMs ?? null, replyTo ?? null, clientKey ?? null);
      const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(lastInsertRowid) as unknown as MessageRow;
      db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').run(row.created_at, c.id);
      // Sending doesn't mark the chat read: a message may have come in that the sender hasn't loaded yet.
      return row;
    });
    res.status(201).json({ message: messageView(db, message, me(req)) });
  });

  return r;
}
