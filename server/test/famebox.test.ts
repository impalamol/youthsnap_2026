import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickFrame } from '../src/routes/famebox.ts';
import { call, db, register, yearsAgo } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const DAY = 24 * 60 * 60_000;
const video = async (u: User) => (await call('POST', '/posts', { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 5000 }, u.token)).body.post.id as number;
const report = (u: User, targetType: string, targetId: number) => call('POST', '/reports', { targetType, targetId, reason: 'Spam' }, u.token);
const box = async (u: User) => (await call('GET', '/famebox', undefined, u.token)).body;

test('an active adult with a public account is in the frame each day, and not again soon', async () => {
  const names = ['Asha', 'Bina', 'Chitra', 'Sita', 'Vani', 'Famous', 'Quiet'];
  const [a, reportedPost, reportedUser, secret, viewer, writer, quiet] = await Promise.all(names.map((n) => register(n)));
  const teen = await register('Tara', yearsAgo(15));
  assert.equal((await box(viewer)).frame, null);
  await call('PATCH', '/users/me', { isPrivate: false }, teen.token);
  const mine = [await video(a), await video(a)];
  const bad = await video(reportedPost);
  for (const u of [reportedUser, secret, teen, quiet]) for (let i = 0; i < 2; i++) await video(u);
  await call('POST', '/posts', { kind: 'text', body: 'Only words' }, writer.token); // nothing to put in the frame
  await call('PATCH', '/users/me', { isPrivate: true }, secret.token);
  const idOf = (u: User) => (db.prepare('SELECT id FROM users WHERE snapname = ?').get(u.snapname) as { id: number }).id;
  await report(viewer, 'post', bad);
  await report(viewer, 'user', idOf(reportedUser));
  // One post this week isn't good activity yet; two are.
  db.prepare("UPDATE posts SET created_at = datetime('now', '-10 days') WHERE id = (SELECT MIN(id) FROM posts WHERE author_id = ?)").run(idOf(quiet));
  await call('POST', `/posts/${mine[0]}/react`, { value: 1 }, viewer.token);
  await call('POST', `/users/${a.snapname}/follow`, undefined, viewer.token);

  await call('PATCH', '/users/me', { bio: 'I paint' }, a.token);

  const today = await box(viewer);
  assert.deepEqual([today.frame.user.snapname, today.frame.bio, today.past], [a.snapname, 'I paint', []]);
  assert.deepEqual(today.frame.posts.map((p: { id: number }) => p.id), mine); // the liked one first
  const told = (await call('GET', '/notifications', undefined, a.token)).body.notifications.filter((n: { type: string }) => n.type === 'famebox');
  assert.equal(told.length, 1);

  // The next day somebody else, even a less active one; then nobody is left.
  pickFrame(db, Date.now() + DAY);
  pickFrame(db, Date.now() + 2 * DAY);
  assert.deepEqual((db.prepare('SELECT user_id id FROM famebox ORDER BY day').all() as { id: number }[]).map((x) => x.id), [idOf(a), idOf(quiet)]);

  await call('POST', `/users/${viewer.snapname}/block`, undefined, a.token);
  assert.equal((await box(viewer)).frame, null);
});
