import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, extractHashtags, me, notify, requireAuth } from '../lib.ts';
import { CAN_SEE_CHALLENGE, authorView, checkAgeGroup, loadPost, viewerAgeGroup, type UserRow } from '../views.ts';
import { messagingBlockReason } from './messages.ts';

interface ChallengeRow {
  id: number;
  author_id: number;
  is_official: number;
  title: string;
  description: string;
  hashtags: string;
  type: 'video' | 'photo' | 'any';
  age_group: string;
  audience: 'public' | 'followers' | 'selected';
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  ends_at: string;
  created_at: string;
  ended: number;
}

const SELECT = `SELECT u.*, ch.*, ch.ends_at <= datetime('now') ended FROM challenges ch JOIN users u ON u.id = ch.author_id`;

const createSchema = z
  .object({
    title: z.string().trim().min(3, 'Give the challenge a title.').max(100),
    description: z.string().trim().max(1000).default(''),
    hashtags: z.string().max(200),
    type: z.enum(['video', 'photo', 'any']),
    // The document lists 8-12 and 12-18; YouthSnap's minimum age is 13.
    ageGroup: z.enum(['all', '13-17', '18-25', '26+']).default('all'),
    audience: z.enum(['public', 'followers', 'selected']).default('public'),
    invite: z.array(z.string().max(30)).max(50, 'You can challenge up to 50 people at once.').default([]),
    days: z.number().int().min(1).max(30).default(7),
    mediaUrl: z.string().max(500).regex(UPLOAD_PATH).optional(),
    mediaType: z.enum(['image', 'video']).optional(),
    official: z.boolean().default(false),
  })
  .refine((c) => !c.mediaUrl === !c.mediaType, 'Attach the photo or video again.')
  .refine((c) => c.audience !== 'selected' || c.invite.length > 0, 'Choose who to challenge.');

/** The challenge, if this user may enter it with a post of `kind` right now; throws otherwise. */
export function openChallengeFor(db: DB, userId: number, challengeId: number, kind: string): ChallengeRow {
  const row = getChallenge(db, userId, challengeId);
  if (row.ended) throw new HttpError(400, 'This challenge has ended.');
  if (row.author_id === userId) throw new HttpError(400, "You can't enter your own challenge.");
  if (row.type === 'any' ? !['photo', 'video'].includes(kind) : kind !== row.type) {
    throw new HttpError(400, row.type === 'any' ? 'Enter with a photo or a video.' : `Enter this challenge with a ${row.type}.`);
  }
  if (db.prepare('SELECT 1 FROM posts WHERE challenge_id = ? AND author_id = ?').get(row.id, userId)) {
    throw new HttpError(400, "You've already entered this challenge. Delete your entry to try again.");
  }
  return row;
}

function getChallenge(db: DB, userId: number, id: number) {
  const row = db.prepare(`${SELECT} WHERE ch.id = ?3 AND ${CAN_SEE_CHALLENGE}`).get(userId, viewerAgeGroup(db, userId), id) as
    | (ChallengeRow & UserRow)
    | undefined;
  if (!row) throw new HttpError(404, 'Challenge not found.');
  return row;
}

export function challengeRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  const view = (c: ChallengeRow & UserRow, viewerId: number) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    hashtags: c.hashtags.split(' '),
    type: c.type,
    ageGroup: c.age_group,
    audience: c.audience,
    mediaUrl: c.media_url,
    mediaType: c.media_type,
    isOfficial: !!c.is_official,
    createdAt: c.created_at,
    endsAt: c.ends_at,
    ended: !!c.ended,
    author: authorView(c),
    isAuthor: c.author_id === viewerId,
    entryCount: (db.prepare('SELECT COUNT(*) n FROM posts WHERE challenge_id = ? AND archived_at IS NULL').get(c.id) as { n: number }).n,
    myEntryId:
      (db.prepare('SELECT id FROM posts WHERE challenge_id = ? AND author_id = ?').get(c.id, viewerId) as { id: number } | undefined)?.id ?? null,
    invited: !!db.prepare('SELECT 1 FROM challenge_invites WHERE challenge_id = ? AND user_id = ?').get(c.id, viewerId),
  });

  /** ?scope=open (default) | invited | mine | ended */
  r.get('/', (req, res) => {
    const scopes: Record<string, string> = {
      open: "ch.ends_at > datetime('now')",
      ended: "ch.ends_at <= datetime('now')",
      invited: "ch.ends_at > datetime('now') AND ch.id IN (SELECT challenge_id FROM challenge_invites WHERE user_id = ?1)",
      mine: '(ch.author_id = ?1 OR ch.id IN (SELECT challenge_id FROM posts WHERE author_id = ?1))',
    };
    const scope = scopes[String(req.query.scope ?? 'open')] ?? scopes.open;
    const rows = db
      .prepare(`${SELECT} WHERE ${scope} AND ${CAN_SEE_CHALLENGE} ORDER BY ch.is_official DESC, ch.id DESC LIMIT 50`)
      .all(me(req), viewerAgeGroup(db, me(req))) as unknown as (ChallengeRow & UserRow)[];
    res.json({ challenges: rows.map((c) => view(c, me(req))) });
  });

  r.post('/', (req, res) => {
    const input = createSchema.parse(req.body);
    const tags = extractHashtags(input.hashtags.split(/[\s,]+/).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' '));
    if (tags.length < 1 || tags.length > 5) throw new HttpError(400, 'Add 1 to 5 hashtags.');

    const creator = db.prepare('SELECT * FROM users WHERE id = ?').get(me(req)) as unknown as UserRow;
    if (input.official && !creator.is_admin) throw new HttpError(403, 'Only YouthSnap can post official challenges.');
    if (input.official && input.audience !== 'public') throw new HttpError(400, 'Official challenges are public.');

    // Challenging someone reaches them directly, so it follows the messaging rules (blocks, teen safety).
    const invited = (input.audience === 'selected' ? [...new Set(input.invite)] : []).map((snapname) => {
      const user = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(snapname) as UserRow | undefined;
      if (!user || user.id === creator.id || messagingBlockReason(db, creator, user) !== null) {
        throw new HttpError(400, `You can't challenge @${snapname}.`);
      }
      return user;
    });

    if (!input.official && input.audience !== 'selected') checkAgeGroup(db, creator.id, input.ageGroup);
    const id = tx(db, () => {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO challenges (author_id, is_official, title, description, hashtags, type, age_group, audience, media_url, media_type, ends_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
        )
        .run(
          creator.id,
          input.official ? 1 : 0,
          input.title,
          input.description,
          tags.join(' '),
          input.type,
          // People picked by name are welcome whatever their age.
          input.audience === 'selected' ? 'all' : input.ageGroup,
          input.audience,
          input.mediaUrl ?? null,
          input.mediaType ?? null,
          `+${input.days} days`,
        );
      const challengeId = Number(lastInsertRowid);
      for (const user of invited) {
        db.prepare('INSERT INTO challenge_invites (challenge_id, user_id) VALUES (?, ?)').run(challengeId, user.id);
        notify(db, user.id, creator.id, 'challenge', challengeId);
      }
      return challengeId;
    });
    res.status(201).json({ challenge: view(getChallenge(db, me(req), id), me(req)) });
  });

  /** The challenge with its entries, most liked first. When it has ended, the top entry is the winner. */
  r.get('/:id', (req: Request, res) => {
    const c = getChallenge(db, me(req), Number(req.params.id));
    const ranked = db
      .prepare(
        `SELECT p.id, (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1) likes
         FROM posts p WHERE p.challenge_id = ? AND p.archived_at IS NULL ORDER BY likes DESC, p.id LIMIT 50`,
      )
      .all(c.id) as { id: number; likes: number }[];
    // Entries from private accounts only show to their followers, so the winner may be hidden too.
    const entries = ranked.map((e) => loadPost(db, me(req), e.id)).filter(Boolean);
    const winner = c.ended && ranked[0]?.likes ? ranked[0].id : null;
    res.json({
      challenge: view(c, me(req)),
      entries,
      winnerPostId: entries.some((e) => e.id === winner) ? winner : null,
    });
  });

  r.post('/:id/end', (req: Request, res) => {
    const c = getChallenge(db, me(req), Number(req.params.id));
    if (c.author_id !== me(req)) throw new HttpError(403, 'Only the creator can end a challenge.');
    if (!c.ended) db.prepare("UPDATE challenges SET ends_at = datetime('now') WHERE id = ?").run(c.id);
    res.json({ challenge: view(getChallenge(db, me(req), c.id), me(req)) });
  });

  /** Entries stay on their authors' profiles as normal posts. */
  r.delete('/:id', (req: Request, res) => {
    const c = getChallenge(db, me(req), Number(req.params.id));
    if (c.author_id !== me(req)) throw new HttpError(403, 'Only the creator can delete a challenge.');
    db.prepare('DELETE FROM challenges WHERE id = ?').run(c.id);
    res.status(204).end();
  });

  return r;
}
