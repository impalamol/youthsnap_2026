import type { DB } from './db.ts';
import { AWARD_KINDS, type AwardKind } from './awards.ts';
import { HttpError, MIN_AGE, adultBornBy, ageGroupOf, ageOn, type NotificationGroup } from './lib.ts';
import { tagPermission } from './tags.ts';

export interface UserRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  mobile: string;
  snapname: string;
  password_hash: string;
  dob: string;
  nickname: string | null;
  native_name: string | null;
  gender: 'female' | 'male' | null;
  bio: string | null;
  avatar_url: string | null;
  activity_status: string;
  mood: string | null;
  mood_at: number | null; // epoch ms
  /** Place among the SnapStars, or null. See snapstars.ts. */
  star_rank: number | null;
  verified: number;
  is_admin: number;
  is_private: number;
  hidden_words: string;
  cover_urls: string;
  nickname_asked: number;
  professional: string | null;
  muted: string;
  tag_permission: 'everyone' | 'following' | 'nobody';
  created_at: string;
}

export interface PostRow {
  id: number;
  author_id: number;
  kind: string;
  body: string;
  title: string | null;
  media_url: string | null;
  link_url: string | null;
  link_title: string | null;
  link_description: string | null;
  duration_ms: number | null;
  media_aspect: number | null;
  format: string | null;
  topic: string | null;
  challenge_id: number | null;
  edited_at: string | null;
  pinned_at: string | null;
  archived_at: string | null;
  view_count: number;
  allow_views: number;
  allow_dislike: number;
  allow_comments: number;
  allow_public_comments: number;
  allow_private_comments: number;
  allow_share: number;
  allow_download: number;
  created_at: string;
}

/** The names and emoji are in the app, see MOODS in format.ts. */
export const MOODS = ['happy', 'loved', 'excited', 'chill', 'motivated', 'grateful', 'missing', 'bored', 'tired', 'stressed', 'sad', 'angry'] as const;
const MOOD_MS = 24 * 60 * 60_000;
/** A mood is of today: after 24 hours it is gone. */
export const moodView = (u: Pick<UserRow, 'mood' | 'mood_at'>) => (u.mood && Date.now() - (u.mood_at ?? 0) < MOOD_MS ? u.mood : null);

export const ACTIVITY_STATUSES = [
  'available',
  'dont_disturb',
  'sleeping',
  'walking',
  'eating',
  'at_college',
  'at_office',
  'car_driving',
  'bike',
  'sick',
  'dance',
  'at_movie',
  'travelling',
] as const;

/** Compact author info embedded in posts, comments, notifications. */
export function authorView(u: Pick<UserRow, 'snapname' | 'first_name' | 'last_name' | 'nickname' | 'native_name' | 'avatar_url' | 'activity_status' | 'star_rank'>) {
  return {
    snapname: u.snapname,
    name: `${u.first_name} ${u.last_name}`,
    nickname: u.nickname,
    nativeName: u.native_name,
    avatarUrl: u.avatar_url,
    activityStatus: u.activity_status,
    isStar: u.star_rank !== null,
  };
}

/** Everything the signed-in user may see about themselves. */
export interface Professional {
  type: 'creator' | 'business';
  category: string;
  /** Shown on the profile as buttons, so people only give what they want everyone to see. */
  email: string;
  phone: string;
  website: string;
}
const professionalView = (u: UserRow) => (u.professional ? (JSON.parse(u.professional) as Professional) : null);

export function selfView(u: UserRow) {
  return {
    id: u.id,
    ...authorView(u),
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    mobile: u.mobile,
    dob: u.dob,
    gender: u.gender,
    mood: moodView(u),
    bio: u.bio,
    // 13–17 year olds get a restricted experience (no DMs from strangers, no contests, etc.).
    isMinor: ageOn(u.dob) < 18,
    isAdmin: !!u.is_admin,
    isPrivate: !!u.is_private,
    professional: professionalView(u),
    hiddenWords: JSON.parse(u.hidden_words) as string[],
    tagPermission: tagPermission(u),
    /** Groups of notifications turned off. */
    muted: JSON.parse(u.muted) as NotificationGroup[],
    coverUrls: JSON.parse(u.cover_urls) as string[],
    /** Spec: ask for a nickname once, after the first login. */
    askNickname: !u.nickname && !u.nickname_asked,
    minAge: MIN_AGE,
  };
}

/** Whether the viewer may see this account's posts and people lists. */
export function canSeeAccount(db: DB, viewerId: number | undefined, u: UserRow) {
  if (!u.is_private || viewerId === u.id) return true;
  return !!(viewerId && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(viewerId, u.id));
}

export function profileView(db: DB, u: UserRow, viewerId: number | undefined) {
  const count = (sql: string) => (db.prepare(sql).get(u.id) as { n: number }).n;
  // Teens write their school or town in a bio. To a stranger it looks empty, which gives nothing away.
  const hidden = ageOn(u.dob) < 18 && !canSeeAccount(db, viewerId, u);
  return {
    id: u.id,
    ...authorView(u),
    ...(hidden ? { activityStatus: 'available' } : {}),
    mood: canSeeAccount(db, viewerId, u) ? moodView(u) : null,
    bio: hidden ? '' : u.bio,
    joinedAt: u.created_at,
    coverUrls: hidden ? [] : (JSON.parse(u.cover_urls) as string[]),
    /** Miss / Mr. titles won, latest first. */
    crowns: db
      .prepare('SELECT c.kind, e.category, substr(c.starts_at, 1, 4) year FROM contest_entries e JOIN contests c ON c.id = e.contest_id WHERE e.author_id = ? AND e.won = 1 ORDER BY c.id DESC LIMIT 5')
      .all(u.id) as { kind: 'nation' | 'world'; category: 'miss' | 'mr'; year: string }[],
    followers: count('SELECT COUNT(*) n FROM follows WHERE followee_id = ?'),
    following: count('SELECT COUNT(*) n FROM follows WHERE follower_id = ?'),
    posts: count('SELECT COUNT(*) n FROM posts WHERE author_id = ? AND archived_at IS NULL'),
    isMe: viewerId === u.id,
    isFollowing: !!(
      viewerId && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(viewerId, u.id)
    ),
    isPrivate: !!u.is_private,
    professional: professionalView(u),
    canSeePosts: canSeeAccount(db, viewerId, u),
    isMuted: !!(viewerId && db.prepare('SELECT 1 FROM mutes WHERE user_id = ? AND muted_id = ?').get(viewerId, u.id)),
    /** The viewer asked to follow this private account and is waiting for an answer. */
    followRequested: !!(
      viewerId && db.prepare('SELECT 1 FROM follow_requests WHERE requester_id = ? AND target_id = ?').get(viewerId, u.id)
    ),
  };
}

const POST_SELECT = `
  SELECT p.*, u.snapname, u.first_name, u.last_name, u.nickname, u.native_name, u.avatar_url, u.activity_status, u.star_rank, u.gender, u.dob, u.mood, u.mood_at
  FROM posts p JOIN users u ON u.id = p.author_id`;

/**
 * Which posts (aliased `p`) the viewer may see: nothing across a block, and a private account's
 * posts only for its followers, and archived posts for no one. Every query that returns posts must use it. Binds the viewer id as ?1.
 */
export const CAN_SEE_POST = `(p.archived_at IS NULL AND (p.author_id = ?1 OR (
  p.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
  AND p.author_id NOT IN (SELECT id FROM users WHERE suspended_until > datetime('now'))
  AND (p.author_id NOT IN (SELECT id FROM users WHERE is_private = 1)
    OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1)))))`;

/** For feeds, on top of CAN_SEE_POST: leaves out muted people and posts marked "Not interested". Profiles and search still show them. */
export const WANTS_POST = `(p.author_id NOT IN (SELECT muted_id FROM mutes WHERE user_id = ?1)
  AND p.id NOT IN (SELECT post_id FROM hidden_posts WHERE user_id = ?1))`;

/** Opening one post by its id: as above, but authors can still open their archived posts. */
export const CAN_OPEN_POST = `(p.author_id = ?1 OR ${CAN_SEE_POST})`;

/**
 * Loads posts matching `where` (which may reference the viewer id as ?1) and hydrates
 * counts, the viewer's own state, and "liked by people you follow".
 */
export function loadPosts(db: DB, viewerId: number, where: string, params: (string | number | null)[] = [], limit = 20, fullText = false) {
  const rows = db
    .prepare(`${POST_SELECT} WHERE ${where} ORDER BY p.id DESC LIMIT ${Math.min(limit, 50)}`)
    .all(viewerId, ...params) as unknown as (PostRow & UserRow)[];
  return hydratePosts(db, viewerId, rows, fullText);
}

export function loadPost(db: DB, viewerId: number, postId: number) {
  return loadPosts(db, viewerId, `p.id = ?2 AND ${CAN_OPEN_POST}`, [postId], 1, true)[0];
}

/**
 * Whether the viewer may see challenge `ch`: right age group, inside its audience, and no block
 * between them and the creator. Binds the viewer id as ?1 and their age group as ?2.
 */
export const CAN_SEE_CHALLENGE = `(ch.author_id = ?1 OR (
  ch.age_group IN ('all', ?2)
  AND (ch.audience = 'public'
    OR (ch.audience = 'followers' AND ch.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1))
    OR ch.id IN (SELECT challenge_id FROM challenge_invites WHERE user_id = ?1))
  AND ch.author_id NOT IN (
    SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)))`;

export function viewerAgeGroup(db: DB, viewerId: number) {
  return ageGroupOf((db.prepare('SELECT dob FROM users WHERE id = ?').get(viewerId) as { dob: string }).dob);
}

/** "13-17" is for teens themselves: a stranger must not be able to gather them, or learn who is one. */
export function checkAgeGroup(db: DB, userId: number, chosen: string) {
  if (chosen === '13-17' && viewerAgeGroup(db, userId) !== '13-17') throw new HttpError(403, 'Only people aged 13 to 17 can start something for that age group.');
}

/**
 * Whether the viewer (?1) may come across user `u` in lists. Adults don't get teens they have nothing to do with.
 * Someone who knows the exact SnapName still finds the profile.
 */
export const MAY_COME_ACROSS = `(u.dob <= ${adultBornBy()}
  OR (SELECT dob FROM users WHERE id = ?1) > ${adultBornBy()}
  OR EXISTS (SELECT 1 FROM follows f WHERE (f.follower_id = ?1 AND f.followee_id = u.id) OR (f.follower_id = u.id AND f.followee_id = ?1)))`;

interface SurveyView {
  options: { id: number; label: string; votes: number | null }[];
  /** Everyone sees how many voted. The split shows only to those who voted, to the author, and to all once it has ended. */
  total: number;
  myVote: number | null;
  endsAt: string;
  ended: boolean;
}

function loadSurveys(db: DB, viewerId: number, posts: PostRow[]) {
  const surveys = new Map<number, SurveyView>();
  const asked = posts.filter((p) => p.format === 'survey');
  if (asked.length === 0) return surveys;
  const rows = db
    .prepare(
      `SELECT o.post_id, o.id, o.label, s.ends_at, s.ends_at <= datetime('now') ended,
         (SELECT COUNT(*) FROM survey_votes v WHERE v.option_id = o.id) votes,
         (SELECT v.option_id FROM survey_votes v WHERE v.post_id = o.post_id AND v.user_id = ?2) mine
       FROM survey_options o JOIN surveys s ON s.post_id = o.post_id
       WHERE o.post_id IN (SELECT value FROM json_each(?1)) ORDER BY o.id`,
    )
    .all(JSON.stringify(asked.map((p) => p.id)), viewerId) as {
    post_id: number; id: number; label: string; ends_at: string; ended: number; votes: number; mine: number | null;
  }[];
  for (const p of asked) {
    const options = rows.filter((r) => r.post_id === p.id);
    if (options.length === 0) continue;
    const { ends_at, ended, mine } = options[0];
    const open = mine !== null || !!ended || p.author_id === viewerId;
    surveys.set(p.id, {
      options: options.map((o) => ({ id: o.id, label: o.label, votes: open ? o.votes : null })),
      total: options.reduce((n, o) => n + o.votes, 0),
      myVote: mine,
      endsAt: ends_at,
      ended: !!ended,
    });
  }
  return surveys;
}

/** Adds counts, photos, tags and so on. Every query covers the whole page, so their number doesn't grow with it. */
function hydratePosts(db: DB, viewerId: number, posts: (PostRow & UserRow)[], fullText: boolean) {
  if (posts.length === 0) return [];
  const ids = JSON.stringify(posts.map((p) => p.id));
  const surveys = loadSurveys(db, viewerId, posts);
  const followed = new Set(
    (
      db
        .prepare('SELECT followee_id id FROM follows WHERE follower_id = ? AND followee_id IN (SELECT value FROM json_each(?))')
        .all(viewerId, JSON.stringify(posts.map((p) => p.author_id))) as { id: number }[]
    ).map((x) => x.id),
  );
  const IDS = '(SELECT value FROM json_each(?1))';
  const count = (sql: string, ...params: number[]) =>
    new Map((db.prepare(sql).all(ids, ...params) as { post_id: number; n: number }[]).map((r) => [r.post_id, r.n]));
  /** Rows by post, in the order they came. */
  const group = <T extends { post_id: number }>(rows: unknown[]) => {
    const map = new Map<number, T[]>();
    for (const row of rows as T[]) map.set(row.post_id, [...(map.get(row.post_id) ?? []), row]);
    return map;
  };

  const likes = count(`SELECT post_id, COUNT(*) n FROM post_reactions WHERE post_id IN ${IDS} AND value = 1 GROUP BY post_id`);
  const dislikes = count(`SELECT post_id, COUNT(*) n FROM post_reactions WHERE post_id IN ${IDS} AND value = -1 GROUP BY post_id`);
  const mine = count(`SELECT post_id, value n FROM post_reactions WHERE post_id IN ${IDS} AND user_id = ?2`, viewerId);
  const comments = count(
    `SELECT c.post_id, COUNT(*) n FROM comments c WHERE c.post_id IN ${IDS} AND ${PRIVATE_COMMENT_FILTER} GROUP BY c.post_id`,
    viewerId,
  );
  const shares = count(`SELECT post_id, COUNT(*) n FROM messages WHERE post_id IN ${IDS} GROUP BY post_id`);
  const reshares = group<{ post_id: number; n: number; mine: number }>(
    db.prepare(`SELECT post_id, COUNT(*) n, MAX(user_id = ?2) mine FROM reshares WHERE post_id IN ${IDS} GROUP BY post_id`).all(ids, viewerId),
  );
  const resharedBy = group<{ post_id: number; snapname: string; at: string }>(
    db
      .prepare(
        `SELECT x.post_id, u.snapname, x.created_at at FROM reshares x
         JOIN follows f ON f.followee_id = x.user_id AND f.follower_id = ?2
         JOIN users u ON u.id = x.user_id
         WHERE x.post_id IN ${IDS} ORDER BY x.created_at DESC, x.rowid DESC`,
      )
      .all(ids, viewerId),
  );
  const saved = group<{ post_id: number; category: string }>(
    db.prepare(`SELECT post_id, category FROM saved_posts WHERE post_id IN ${IDS} AND user_id = ?2`).all(ids, viewerId),
  );
  const likedByFollowing = group<{ post_id: number; snapname: string }>(
    db
      .prepare(
        `SELECT post_id, snapname FROM (
           SELECT r.post_id, u.snapname, ROW_NUMBER() OVER (PARTITION BY r.post_id ORDER BY r.created_at DESC, r.user_id) place
           FROM post_reactions r
           JOIN follows f ON f.followee_id = r.user_id AND f.follower_id = ?2
           JOIN users u ON u.id = r.user_id
           WHERE r.post_id IN ${IDS} AND r.value = 1)
         WHERE place <= 3 ORDER BY post_id, place`,
      )
      .all(ids, viewerId),
  );
  const photos = group<{ post_id: number; url: string; aspect: number }>(
    db.prepare(`SELECT post_id, url, aspect FROM post_photos WHERE post_id IN ${IDS} ORDER BY post_id, position`).all(ids),
  );
  const awards = group<{ post_id: number; kind: AwardKind }>(
    db.prepare(`SELECT post_id, kind FROM awards WHERE post_id IN ${IDS}`).all(ids),
  );
  // Private tags only for the author and the person tagged; nobody across a block with the viewer.
  const tags = group<UserRow & { post_id: number; tag_private: number }>(
    db
      .prepare(
        `SELECT u.*, t.post_id, t.is_private tag_private FROM post_tags t
         JOIN users u ON u.id = t.user_id
         JOIN posts p ON p.id = t.post_id
         WHERE t.post_id IN ${IDS} AND (t.is_private = 0 OR ?2 IN (t.user_id, p.author_id))
           AND t.user_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?2 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?2)
         ORDER BY t.rowid`,
      )
      .all(ids, viewerId),
  );
  // Entries are public posts, but a private challenge's title is only shown to people who can open it.
  const challengeIds = [...new Set(posts.flatMap((p) => p.challenge_id ?? []))];
  const challenges = new Map(
    challengeIds.length
      ? (
          db
            .prepare(`SELECT ch.id, ch.title FROM challenges ch WHERE ch.id IN (SELECT value FROM json_each(?3)) AND ${CAN_SEE_CHALLENGE}`)
            .all(viewerId, viewerAgeGroup(db, viewerId), JSON.stringify(challengeIds)) as { id: number; title: string }[]
        ).map((c) => [c.id, c])
      : [],
  );

  return posts.map((p) =>
    postView(p, viewerId, {
      fullText,
      follows: followed.has(p.author_id),
      survey: surveys.get(p.id) ?? null,
      likes: likes.get(p.id) ?? 0,
      dislikes: dislikes.get(p.id) ?? 0,
      mine: mine.get(p.id) ?? 0,
      comments: comments.get(p.id) ?? 0,
      shares: shares.get(p.id) ?? 0,
      reshares: reshares.get(p.id)?.[0].n ?? 0,
      reshared: !!reshares.get(p.id)?.[0].mine,
      resharedBy: resharedBy.get(p.id)?.[0] ?? null,
      savedIn: saved.get(p.id)?.[0].category ?? null,
      likedByFollowing: (likedByFollowing.get(p.id) ?? []).map((r) => r.snapname),
      // Posts from before multi-photo support only have media_url.
      photos: p.kind !== 'photo' ? [] : (photos.get(p.id) ?? (p.media_url ? [{ url: p.media_url, aspect: 1 }] : [])),
      tags: tags.get(p.id) ?? [],
      awards: topAwards((awards.get(p.id) ?? []).map((a) => a.kind)),
      challenge: (p.challenge_id && challenges.get(p.challenge_id)) || null,
    }),
  );
}

/** The biggest reward badge, and ViralFire below it. */
function topAwards(kinds: AwardKind[]): AwardKind[] {
  const reward = AWARD_KINDS.find((k) => k !== 'viral' && kinds.includes(k));
  return [...(reward ? [reward] : []), ...(kinds.includes('viral') ? (['viral'] as const) : [])];
}

interface PostExtras {
  awards: AwardKind[];
  likes: number;
  fullText: boolean;
  /** The viewer follows the author. */
  follows: boolean;
  survey: SurveyView | null;
  dislikes: number;
  mine: number;
  comments: number;
  shares: number;
  reshares: number;
  reshared: boolean;
  resharedBy: { snapname: string; at: string } | null;
  savedIn: string | null;
  likedByFollowing: string[];
  photos: { url: string; aspect: number }[];
  tags: (UserRow & { tag_private: number })[];
  challenge: { id: number; title: string } | null;
}

const EXCERPT = 400;

/** The start of a long text, ending at a whole word. */
function excerpt(text: string) {
  if (text.length <= EXCERPT) return text;
  const cut = text.slice(0, EXCERPT);
  return `${cut.slice(0, Math.max(cut.search(/\s\S*$/), EXCERPT / 2))}…`;
}

function postView(p: PostRow & UserRow, viewerId: number, x: PostExtras) {
  const isAuthor = p.author_id === viewerId;
  return {
    id: p.id,
    kind: p.kind,
    // Lists carry only the start of a blog, so a page of the feed stays small on slow networks.
    body: p.format === 'blog' && !x.fullText ? excerpt(p.body) : p.body,
    readMinutes: p.format === 'blog' ? Math.max(1, Math.round(p.body.split(/\s+/).length / 200)) : null,
    survey: x.survey,
    topic: p.topic,
    title: p.title,
    mediaUrl: p.media_url,
    photos: x.photos.map(({ url, aspect }) => ({ url, aspect })),
    linkUrl: p.link_url,
    linkPreview: p.link_title ? { title: p.link_title, description: p.link_description ?? '' } : null,
    tags: x.tags.map((u) => ({ user: authorView(u), isPrivate: !!u.tag_private, isMe: u.id === viewerId })),
    durationMs: p.duration_ms,
    videoAspect: p.media_aspect,
    format: p.format,
    challenge: x.challenge && { id: x.challenge.id, title: x.challenge.title },
    createdAt: p.created_at,
    edited: !!p.edited_at,
    pinned: !!p.pinned_at,
    awards: x.awards,
    archived: !!p.archived_at,
    author: authorView(p),
    // For the heart beside the name. People under 18 stay gray to everyone who doesn't follow them.
    authorGender: isAuthor || x.follows || ageOn(p.dob) >= 18 ? p.gender : null,
    authorMood: moodView(p),
    isAuthor,
    likes: x.likes,
    dislikes: p.allow_dislike ? x.dislikes : null,
    myReaction: x.mine,
    views: p.allow_views || isAuthor ? p.view_count : null,
    commentCount: x.comments,
    shareCount: x.shares,
    reshareCount: x.reshares,
    reshared: x.reshared,
    /** Someone the viewer follows who reshared it. */
    resharedBy: x.resharedBy && { snapname: x.resharedBy.snapname, at: x.resharedBy.at },
    likedByFollowing: x.likedByFollowing,
    savedIn: x.savedIn,
    controls: {
      views: !!p.allow_views,
      dislike: !!p.allow_dislike,
      comments: !!p.allow_comments,
      publicComments: !!p.allow_public_comments,
      privateComments: !!p.allow_private_comments,
      share: !!p.allow_share,
      download: !!p.allow_download,
    },
  };
}

/**
 * A private comment is visible only to its author, the post's author, and — for a reply —
 * the author of the comment being replied to. A comment caught by the post author's hidden
 * words is visible only to its own author and the post's author. The viewer id must be bound as ?2 and the
 * comments table aliased as `c`.
 */
export const PRIVATE_COMMENT_FILTER = `(NOT EXISTS (
    SELECT 1 FROM blocks b WHERE (b.blocker_id = ?2 AND b.blocked_id IN (c.author_id, (SELECT author_id FROM comments pc WHERE pc.id = c.parent_id)))
      OR (b.blocked_id = ?2 AND b.blocker_id IN (c.author_id, (SELECT author_id FROM comments pc WHERE pc.id = c.parent_id))))
  AND (c.hidden = 0 OR ?2 IN (c.author_id, (SELECT author_id FROM posts WHERE id = c.post_id)))
  AND NOT EXISTS (SELECT 1 FROM comments pc WHERE pc.id = c.parent_id AND pc.hidden = 1
    AND ?2 NOT IN (pc.author_id, (SELECT author_id FROM posts WHERE id = c.post_id)))
  AND (c.is_private = 0 OR ?2 IN (
  c.author_id,
  (SELECT author_id FROM posts WHERE id = c.post_id),
  (SELECT author_id FROM comments pc WHERE pc.id = c.parent_id))))`;
