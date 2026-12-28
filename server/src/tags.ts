import { z } from 'zod';
import type { DB } from './db.ts';
import { HttpError, ageOn, isBlockedBetween, notify } from './lib.ts';
import { canSeeAccount, type UserRow } from './views.ts';

export const TAG_PERMISSIONS = ['everyone', 'following', 'nobody'] as const;
export type TagPermission = (typeof TAG_PERMISSIONS)[number];
export const MAX_TAGS = 20;

/** Who may tag this person. Teens can only be tagged by people they follow, whatever they chose. */
export function tagPermission(u: Pick<UserRow, 'dob' | 'tag_permission'>): TagPermission {
  return u.tag_permission === 'everyone' && ageOn(u.dob) < 18 ? 'following' : u.tag_permission;
}

/** Whether `tagger` may tag `target` in their own posts. */
export function canTag(db: DB, tagger: UserRow, target: UserRow): boolean {
  if (tagger.id === target.id || !target.verified || isBlockedBetween(db, tagger.id, target.id)) return false;
  // Being tagged in something you may not open would only be confusing.
  if (!canSeeAccount(db, target.id, tagger)) return false;
  const permission = tagPermission(target);
  if (permission === 'nobody') return false;
  return permission === 'everyone' || !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(target.id, tagger.id);
}

export const tagsSchema = z
  .array(z.object({ snapname: z.string().max(30), isPrivate: z.boolean().default(false) }))
  .max(MAX_TAGS, `You can tag up to ${MAX_TAGS} people in a post.`);

/** Makes `tags` the post's tags. People already tagged stay, even if they changed their permission since, but a private tag needs their permission to become public. Call inside a transaction. */
export function setPostTags(db: DB, postId: number, author: UserRow, tags: z.infer<typeof tagsSchema>) {
  const current = new Map(
    (db.prepare('SELECT user_id, is_private FROM post_tags WHERE post_id = ?').all(postId) as { user_id: number; is_private: number }[]).map((r) => [r.user_id, !!r.is_private]),
  );
  const wanted = new Map<number, boolean>();
  for (const tag of tags) {
    const user = db.prepare('SELECT * FROM users WHERE snapname = ?').get(tag.snapname) as UserRow | undefined;
    if (!user || ((!current.has(user.id) || (current.get(user.id) && !tag.isPrivate)) && !canTag(db, author, user))) throw new HttpError(400, `@${tag.snapname} can’t be tagged.`);
    wanted.set(user.id, tag.isPrivate);
  }
  db.prepare('DELETE FROM post_tags WHERE post_id = ?').run(postId);
  const insert = db.prepare('INSERT INTO post_tags (post_id, user_id, is_private) VALUES (?, ?, ?)');
  for (const [userId, isPrivate] of wanted) {
    insert.run(postId, userId, isPrivate ? 1 : 0);
    if (!current.has(userId)) notify(db, userId, author.id, 'tag', postId);
  }
}
