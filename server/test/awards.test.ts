import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endedPeriod, grantAwards } from '../src/awards.ts';
import { call, db, register } from './helpers.ts';

type User = Awaited<ReturnType<typeof register>>;
const DAY = 24 * 60 * 60_000;
const newPost = async (u: User, body = 'hello') => (await call('POST', '/posts', { kind: 'text', body }, u.token)).body.post.id as number;
const like = (u: User, id: number) => call('POST', `/posts/${id}/react`, { value: 1 }, u.token);
const follow = (u: User, who: User) => call('POST', `/users/${who.snapname}/follow`, {}, u.token);
const view = (u: User, id: number) => call('POST', `/posts/${id}/view`, {}, u.token);
const awardsOf = async (u: User, id: number) => (await call('GET', `/posts/${id}`, undefined, u.token)).body.post.awards;
const types = async (u: User) => (await call('GET', '/notifications', undefined, u.token)).body.notifications.map((n: { type: string }) => n.type);

test('periods follow the Indian calendar', () => {
  const now = Date.parse('2026-12-28T19:00:00Z'); // 00:30 on Tuesday 29 December in India
  assert.deepEqual(endedPeriod('day', now), { name: '2026-12-28', start: Date.parse('2026-12-27T18:30:00Z'), end: Date.parse('2026-12-28T18:30:00Z') });
  assert.equal(endedPeriod('week', now).name, '2026-12-21');
  assert.equal(endedPeriod('month', now).name, '2026-11-01');
  assert.equal(endedPeriod('year', now).name, '2025-01-01');
  assert.equal(endedPeriod('month', Date.parse('2027-01-05T00:00:00Z')).name, '2026-12-01');
  assert.equal(endedPeriod('week', Date.parse('2027-01-03T12:00:00Z')).name, '2026-12-21'); // a Sunday is still in its week
});

test('likes from followers win Post of the Day, reach wins ViralFire, and private accounts take no part', async () => {
  const [a, b, c, d, e] = [await register('Asha'), await register('Bina'), await register('Chitra'), await register('Dev'), await register('Esha')];
  await follow(c, a);
  await follow(d, a);
  await follow(c, b);
  const [liked, strangers, secret] = [await newPost(a), await newPost(b), await newPost(e)];
  for (const u of [c, d]) await like(u, liked);
  for (const u of [a, c, d, e]) await like(u, strangers); // four likes, but only one from a follower
  for (const u of [a, c, d]) await view(u, strangers);
  await view(c, strangers); // seeing it twice counts once
  await view(b, strangers); // the author doesn't count
  for (const u of [a, b, c, d]) await view(u, secret);
  await call('PATCH', '/users/me', { isPrivate: true }, e.token);

  grantAwards(db); // today isn't over yet
  assert.deepEqual(await awardsOf(a, liked), []);
  const tomorrow = Date.now() + DAY;
  grantAwards(db, tomorrow);
  grantAwards(db, tomorrow);
  assert.deepEqual(await awardsOf(d, liked), ['day']);
  assert.deepEqual(await awardsOf(d, strangers), ['viral']);
  assert.equal((await types(a)).filter((x: string) => x === 'award_day').length, 1);
  const { score } = db.prepare("SELECT score FROM awards WHERE kind = 'viral' AND post_id IS NOT NULL").get() as { score: number };
  assert.equal(score, 3);

  const trending = (await call('GET', '/posts/trending', undefined, d.token)).body;
  assert.deepEqual(trending.posts.map((p: { id: number }) => p.id), [strangers]); // e's account is private now
  assert.deepEqual(trending.winners.map((w: { kind: string }) => w.kind), ['day', 'viral']);
  assert.deepEqual((await call('GET', '/insights/achievements', undefined, a.token)).body.awards.map((x: { postId: number }) => x.postId), [liked]);

  // A week later it is also Post of the Week; only the biggest reward shows.
  grantAwards(db, Date.now() + 7 * DAY);
  const kinds = (db.prepare('SELECT kind FROM awards WHERE post_id = ?').all(liked) as { kind: string }[]).map((x) => x.kind);
  assert.equal(kinds.includes('day') && kinds.includes('week'), true);
  // Around New Year or the end of a month, that week can also end the month or the year.
  assert.deepEqual(await awardsOf(d, liked), [['year', 'month', 'week'].find((k) => kinds.includes(k))]);

  // A deleted winner isn't replaced, and blocked people don't see the winner.
  await call('POST', `/users/${a.snapname}/block`, {}, d.token);
  assert.equal((await call('GET', '/posts/trending', undefined, d.token)).body.winners.some((w: { post: { id: number } }) => w.post.id === liked), false);
  await call('DELETE', `/posts/${liked}`, undefined, a.token);
  grantAwards(db, tomorrow);
  assert.equal((await awardsOf(d, strangers)).includes('day'), false);
});

test('credits follow the table in the document, with a daily limit', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const get = async (u: User) => (await call('GET', '/insights/achievements', undefined, u.token)).body;
  const fresh = await get(a);
  assert.equal(fresh.credits, 1000);
  assert.deepEqual(fresh.gems.filter((g: { reached: boolean }) => g.reached).map((g: { name: string }) => g.name), ['Bronze']);
  const photo = { kind: 'photo', photos: [{ url: '/uploads/a.jpg', aspect: 1 }] };
  await newPost(a); // text posts earn nothing
  const first = (await call('POST', '/posts', photo, a.token)).body.post.id;
  await call('POST', '/posts', { kind: 'video', mediaUrl: '/uploads/a.mp4', durationMs: 5000 }, a.token);
  assert.equal((await get(a)).credits, 1030);
  await call('DELETE', `/posts/${first}`, undefined, a.token);
  assert.equal((await get(a)).credits, 1020);
  for (let i = 0; i < 12; i++) await call('POST', '/posts', photo, b.token);
  assert.equal((await get(b)).credits, 1100);

  const challenge = (
    await call('POST', '/challenges', { title: 'Rain', hashtags: '#rain', type: 'photo', days: 3 }, b.token)
  ).body.challenge;
  const entry = (await call('POST', '/posts', { ...photo, challengeId: challenge.id }, a.token)).body.post.id;
  assert.equal((await get(a)).credits, 1070);
  await like(b, entry);
  db.prepare("UPDATE challenges SET ends_at = datetime('now', '-1 minute') WHERE id = ?").run(challenge.id);
  assert.equal((await get(a)).credits, 1170);
});

test('statistics count other people only', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const id = await newPost(a);
  await follow(b, a);
  for (const u of [a, b]) {
    await like(u, id);
    await view(u, id);
    await call('POST', `/posts/${id}/comments`, { body: 'hi' }, u.token);
  }
  const { recent, totals, topPosts } = (await call('GET', '/insights/statistics', undefined, a.token)).body;
  assert.deepEqual(recent, { followers: 1, posts: 1, likes: 1, comments: 1, shares: 0, people: 1 });
  assert.deepEqual(totals, { followers: 1, posts: 1, likes: 1, views: 1 });
  assert.deepEqual(topPosts.map((p: { id: number }) => p.id), [id]);
});

test('notifications can be turned off by group', async () => {
  const [a, b] = [await register('Asha'), await register('Bina')];
  const id = await newPost(a);
  assert.equal((await call('PATCH', '/users/me', { muted: ['login'] }, a.token)).status, 400);
  assert.deepEqual((await call('PATCH', '/users/me', { muted: ['likes', 'likes'] }, a.token)).body.user.muted, ['likes']);
  await like(b, id);
  await follow(b, a);
  assert.deepEqual(await types(a), ['follow']);
  await call('PATCH', '/users/me', { muted: ['photos'] }, b.token);
  await call('PATCH', '/users/me', { avatarUrl: '/uploads/a.jpg', photoNotice: 'followers' }, a.token);
  assert.deepEqual(await types(b), []);
  await call('PATCH', '/users/me', { muted: [] }, a.token);
  await call('POST', `/posts/${id}/react`, { value: 0 }, b.token);
  await like(b, id);
  assert.deepEqual(await types(a), ['like', 'follow']);
});
