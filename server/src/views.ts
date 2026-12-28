import type { DB } from './db.ts';
import { MIN_AGE, ageGroupOf, ageOn } from './lib.ts';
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
  bio: string | null;
  avatar_url: string | null;
  activity_status: string;
  verified: number;
  is_admin: number;
  is_private: number;
  hidden_words: string;
  cover_urls: string;
  nickname_asked: number;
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
  format: string | null;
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
export function authorView(u: Pick<UserRow, 'snapname' | 'first_name' | 'last_name' | 'nickname' | 'native_name' | 'avatar_url' | 'activity_status'>) {
  return {
    snapname: u.snapname,
    name: `${u.first_name} ${u.last_name}`,
    nickname: u.nickname,
    nativeName: u.native_name,
    avatarUrl: u.avatar_url,
    activityStatus: u.activity_status,
  };
}

/** Everything the signed-in user may see about themselves. */
export function selfView(u: UserRow) {
  return {
    id: u.id,
    ...authorView(u),
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    mobile: u.mobile,
    dob: u.dob,
    bio: u.bio,
    // 13–17 year olds get a restricted experience (no DMs from strangers, no contests, etc.).
    isMinor: ageOn(u.dob) < 18,
    isAdmin: !!u.is_admin,
    isPrivate: !!u.is_private,
    hiddenWords: JSON.parse(u.hidden_words) as string[],
    tagPermission: tagPermission(u),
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
  return {
    id: u.id,
    ...authorView(u),
    bio: u.bio,
    joinedAt: u.created_at,
    coverUrls: JSON.parse(u.cover_urls) as string[],
    followers: count('SELECT COUNT(*) n FROM follows WHERE followee_id = ?'),
    following: count('SELECT COUNT(*) n FROM follows WHERE follower_id = ?'),
    posts: count('SELECT COUNT(*) n FROM posts WHERE author_id = ? AND archived_at IS NULL'),
    isMe: viewerId === u.id,
    isFollowing: !!(
      viewerId && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(viewerId, u.id)
    ),
    isPrivate: !!u.is_private,
    canSeePosts: canSeeAccount(db, viewerId, u),
    /** The viewer asked to follow this private account and is waiting for an answer. */
    followRequested: !!(
      viewerId && db.prepare('SELECT 1 FROM follow_requests WHERE requester_id = ? AND target_id = ?').get(viewerId, u.id)
    ),
  };
}

const POST_SELECT = `
  SELECT p.*, u.snapname, u.first_name, u.last_name, u.nickname, u.native_name, u.avatar_url, u.activity_status
  FROM posts p JOIN users u ON u.id = p.author_id`;

/**
 * Which posts (aliased `p`) the viewer may see: nothing across a block, and a private account's
 * posts only for its followers, and archived posts for no one. Every query that returns posts must use it. Binds the viewer id as ?1.
 */
export const CAN_SEE_POST = `(p.archived_at IS NULL AND (p.author_id = ?1 OR (
  p.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
  AND (p.author_id NOT IN (SELECT id FROM users WHERE is_private = 1)
    OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1)))))`;

/** Opening one post by its id: as above, but authors can still open their archived posts. */
export const CAN_OPEN_POST = `(p.author_id = ?1 OR ${CAN_SEE_POST})`;

/**
 * Loads posts matching `where` (which may reference the viewer id as ?1) and hydrates
 * counts, the viewer's own state, and "liked by people you follow".
 */
export function loadPosts(db: DB, viewerId: number, where: string, params: (string | number | null)[] = [], limit = 20) {
  const rows = db
    .prepare(`${POST_SELECT} WHERE ${where} ORDER BY p.id DESC LIMIT ${Math.min(limit, 50)}`)
    .all(viewerId, ...params) as unknown as (PostRow & UserRow)[];
  return rows.map((row) => hydratePost(db, viewerId, row));
}

export function loadPost(db: DB, viewerId: number, postId: number) {
  return loadPosts(db, viewerId, `p.id = ?2 AND ${CAN_OPEN_POST}`, [postId], 1)[0];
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

function hydratePost(db: DB, viewerId: number, p: PostRow & UserRow) {
  const isAuthor = p.author_id === viewerId;
  const reactions = db
    .prepare('SELECT SUM(value = 1) likes, SUM(value = -1) dislikes FROM post_reactions WHERE post_id = ?')
    .get(p.id) as { likes: number | null; dislikes: number | null };
  const mine = db.prepare('SELECT value FROM post_reactions WHERE post_id = ? AND user_id = ?').get(p.id, viewerId) as
    | { value: number }
    | undefined;
  const likedByFollowing = db
    .prepare(
      `SELECT u.snapname FROM post_reactions r
       JOIN follows f ON f.followee_id = r.user_id AND f.follower_id = ?
       JOIN users u ON u.id = r.user_id
       WHERE r.post_id = ? AND r.value = 1 ORDER BY r.created_at DESC LIMIT 3`,
    )
    .all(viewerId, p.id) as { snapname: string }[];
  const comments = db
    .prepare(`SELECT COUNT(*) n FROM comments c WHERE c.post_id = ? AND ${PRIVATE_COMMENT_FILTER}`)
    .get(p.id, viewerId) as { n: number };
  const shares = db.prepare('SELECT COUNT(*) n FROM messages WHERE post_id = ?').get(p.id) as { n: number };
  const saved = db.prepare('SELECT category FROM saved_posts WHERE user_id = ? AND post_id = ?').get(viewerId, p.id) as
    | { category: string }
    | undefined;

  const photos =
    p.kind === 'photo'
      ? (db.prepare('SELECT url, aspect FROM post_photos WHERE post_id = ? ORDER BY position').all(p.id) as { url: string; aspect: number }[])
      : [];
  // Posts from before multi-photo support only have media_url.
  if (p.kind === 'photo' && p.media_url && photos.length === 0) photos.push({ url: p.media_url, aspect: 1 });

  // Private tags only for the author and the person tagged; nobody across a block with the viewer.
  const tags = db
    .prepare(
      `SELECT u.*, t.is_private tag_private FROM post_tags t JOIN users u ON u.id = t.user_id
       WHERE t.post_id = ?2 AND (t.is_private = 0 OR ?1 IN (t.user_id, ?3))
         AND t.user_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)
       ORDER BY t.rowid`,
    )
    .all(viewerId, p.id, p.author_id) as unknown as (UserRow & { tag_private: number })[];

  // Entries are public posts, but a private challenge's title is only shown to people who can open it.
  const challenge = p.challenge_id
    ? (db
        .prepare(`SELECT ch.id, ch.title FROM challenges ch WHERE ch.id = ?3 AND ${CAN_SEE_CHALLENGE}`)
        .get(viewerId, viewerAgeGroup(db, viewerId), p.challenge_id) as { id: number; title: string } | undefined)
    : undefined;

  return {
    id: p.id,
    kind: p.kind,
    body: p.body,
    title: p.title,
    mediaUrl: p.media_url,
    photos: photos.map((x) => ({ url: x.url, aspect: x.aspect })),
    linkUrl: p.link_url,
    linkPreview: p.link_title ? { title: p.link_title, description: p.link_description ?? '' } : null,
    tags: tags.map((u) => ({ user: authorView(u), isPrivate: !!u.tag_private, isMe: u.id === viewerId })),
    durationMs: p.duration_ms,
    format: p.format,
    challenge: challenge ? { id: challenge.id, title: challenge.title } : null,
    createdAt: p.created_at,
    edited: !!p.edited_at,
    pinned: !!p.pinned_at,
    archived: !!p.archived_at,
    author: authorView(p),
    isAuthor,
    likes: reactions.likes ?? 0,
    dislikes: p.allow_dislike ? (reactions.dislikes ?? 0) : null,
    myReaction: mine?.value ?? 0,
    views: p.allow_views || isAuthor ? p.view_count : null,
    commentCount: comments.n,
    shareCount: shares.n,
    likedByFollowing: likedByFollowing.map((r) => r.snapname),
    savedIn: saved?.category ?? null,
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
export const PRIVATE_COMMENT_FILTER = `((c.hidden = 0 OR ?2 IN (c.author_id, (SELECT author_id FROM posts WHERE id = c.post_id)))
  AND (c.is_private = 0 OR ?2 IN (
  c.author_id,
  (SELECT author_id FROM posts WHERE id = c.post_id),
  (SELECT author_id FROM comments pc WHERE pc.id = c.parent_id))))`;
