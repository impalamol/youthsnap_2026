import type { DB } from './db.ts';
import { MIN_AGE, ageOn } from './lib.ts';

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
    minAge: MIN_AGE,
  };
}

export function profileView(db: DB, u: UserRow, viewerId: number | undefined) {
  const count = (sql: string) => (db.prepare(sql).get(u.id) as { n: number }).n;
  return {
    id: u.id,
    ...authorView(u),
    bio: u.bio,
    joinedAt: u.created_at,
    followers: count('SELECT COUNT(*) n FROM follows WHERE followee_id = ?'),
    following: count('SELECT COUNT(*) n FROM follows WHERE follower_id = ?'),
    posts: count('SELECT COUNT(*) n FROM posts WHERE author_id = ?'),
    isMe: viewerId === u.id,
    isFollowing: !!(
      viewerId && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(viewerId, u.id)
    ),
  };
}

const POST_SELECT = `
  SELECT p.*, u.snapname, u.first_name, u.last_name, u.nickname, u.native_name, u.avatar_url, u.activity_status
  FROM posts p JOIN users u ON u.id = p.author_id`;

/** SQL fragment hiding content from or by users the viewer has blocked (expects viewer id as ?). */
export const NOT_BLOCKED = `p.author_id NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)`;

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
  return loadPosts(db, viewerId, `p.id = ?2 AND ${NOT_BLOCKED}`, [postId], 1)[0];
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
  const saved = db.prepare('SELECT category FROM saved_posts WHERE user_id = ? AND post_id = ?').get(viewerId, p.id) as
    | { category: string }
    | undefined;

  return {
    id: p.id,
    kind: p.kind,
    body: p.body,
    title: p.title,
    mediaUrl: p.media_url,
    linkUrl: p.link_url,
    createdAt: p.created_at,
    author: authorView(p),
    isAuthor,
    likes: reactions.likes ?? 0,
    dislikes: p.allow_dislike ? (reactions.dislikes ?? 0) : null,
    myReaction: mine?.value ?? 0,
    views: p.allow_views || isAuthor ? p.view_count : null,
    commentCount: comments.n,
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
 * the author of the comment being replied to. The viewer id must be bound as ?2 and the
 * comments table aliased as `c`.
 */
export const PRIVATE_COMMENT_FILTER = `(c.is_private = 0 OR ?2 IN (
  c.author_id,
  (SELECT author_id FROM posts WHERE id = c.post_id),
  (SELECT author_id FROM comments pc WHERE pc.id = c.parent_id)))`;
