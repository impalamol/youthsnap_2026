import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, db, register, yearsAgo } from './helpers.ts';

const get = (path: string, token: string) => call('GET', path, undefined, token);
const post = (path: string, token: string, body: object = {}) => call('POST', path, body, token);
const names = (r: { body: { users: { snapname: string }[] } }) => r.body.users.map((u) => u.snapname);

test('teens start private and adults start public', async () => {
  assert.equal((await register('Teen', yearsAgo(15))).user.isPrivate, true);
  assert.equal((await register('Adult', yearsAgo(20))).user.isPrivate, false);
});

test("a private account's posts are hidden everywhere from people it hasn't accepted", async () => {
  const [owner, stranger] = [await register('Owner'), await register('Stranger')];
  await call('PATCH', '/users/me', { isPrivate: true }, owner.token);
  const made = await post('/posts', owner.token, {
    kind: 'photo',
    body: 'secretword #hiddentag',
    photos: [{ url: '/uploads/a.jpg', aspect: 1 }],
  });
  const id = made.body.post.id as number;
  const clip = await post('/posts', owner.token, { kind: 'video', mediaUrl: '/uploads/v.mp4', durationMs: 5000 });

  const lists = [
    '/posts/feed?scope=discover',
    '/posts/explore',
    '/posts/reels',
    '/posts/hashtag/hiddentag',
    '/search?q=secretword',
    `/users/${owner.snapname}/posts`,
  ];
  const seen = async () => {
    const found: string[] = [];
    for (const path of lists) {
      const r = await get(path, stranger.token);
      if (r.body.posts.some((p: { id: number }) => p.id === id || p.id === clip.body.post.id)) found.push(path);
    }
    return found;
  };
  assert.deepEqual(await seen(), []);
  assert.equal((await get('/posts/hashtag/hiddentag', stranger.token)).body.postCount, 0);
  assert.deepEqual((await get('/search?q=hiddentag', stranger.token)).body.hashtags, []);
  assert.ok(!JSON.stringify((await get('/posts/trending-hashtags', stranger.token)).body).includes('hiddentag'));

  // Knowing the id doesn't help either.
  assert.equal((await get(`/posts/${id}`, stranger.token)).status, 404);
  assert.equal((await get(`/posts/${id}/comments`, stranger.token)).status, 404);
  assert.equal((await post(`/posts/${id}/react`, stranger.token, { value: 1 })).status, 404);
  assert.equal((await post(`/posts/${id}/comments`, stranger.token, { body: 'hi' })).status, 404);
  assert.equal((await get(`/users/${owner.snapname}/followers`, stranger.token)).status, 403);
  const profile = (await get(`/users/${owner.snapname}`, stranger.token)).body.user;
  assert.deepEqual([profile.isPrivate, profile.canSeePosts, profile.posts], [true, false, 2]);

  // Accepted followers see it all (Explore only shows people you don't follow yet).
  await post(`/users/${owner.snapname}/follow`, stranger.token);
  await post(`/users/${stranger.snapname}/follow-request`, owner.token);
  assert.deepEqual(await seen(), lists.filter((l) => l !== '/posts/explore'));
  assert.equal((await get(`/posts/${id}`, stranger.token)).status, 200);

  // Removed followers lose access again, including to posts they saved.
  await call('PUT', `/posts/${id}/save`, {}, stranger.token);
  await call('DELETE', `/users/${stranger.snapname}/follower`, undefined, owner.token);
  assert.deepEqual((await get('/posts/saved', stranger.token)).body.posts, []);
  assert.deepEqual(await seen(), []);
});

test('follow requests: ask, take back, decline, accept', async () => {
  const [owner, fan] = [await register('Owner'), await register('Fan')];
  await call('PATCH', '/users/me', { isPrivate: true }, owner.token);
  const ask = () => post(`/users/${owner.snapname}/follow`, fan.token);
  const waiting = async () => names(await get('/users/me/follow-requests', owner.token));
  const notes = async (token: string, type: string) =>
    (await get('/notifications', token)).body.notifications.filter((n: { type: string }) => n.type === type).length;

  const asked = (await ask()).body.user;
  assert.deepEqual([asked.isFollowing, asked.followRequested, asked.followers], [false, true, 0]);
  await ask();
  assert.deepEqual(await waiting(), [fan.snapname]);
  assert.equal(await notes(owner.token, 'follow_request'), 1);

  await call('DELETE', `/users/${owner.snapname}/follow`, undefined, fan.token);
  assert.deepEqual(await waiting(), []);
  assert.equal(await notes(owner.token, 'follow_request'), 0);

  await ask();
  await call('DELETE', `/users/${fan.snapname}/follow-request`, undefined, owner.token);
  assert.equal((await get(`/users/${owner.snapname}`, fan.token)).body.user.followRequested, false);
  // Accepting something that isn't there must not create a follower.
  assert.equal((await post(`/users/${fan.snapname}/follow-request`, owner.token)).status, 404);
  assert.equal((await get(`/users/${owner.snapname}`, fan.token)).body.user.isFollowing, false);

  await ask();
  assert.equal((await post(`/users/${fan.snapname}/follow-request`, owner.token)).status, 200);
  assert.equal((await get(`/users/${owner.snapname}`, fan.token)).body.user.isFollowing, true);
  assert.equal(await notes(fan.token, 'follow_accepted'), 1);
});

test('going public accepts everyone waiting; blocking clears requests', async () => {
  const [owner, a, b] = [await register('Owner'), await register('One'), await register('Two')];
  await call('PATCH', '/users/me', { isPrivate: true }, owner.token);
  for (const x of [a, b]) await post(`/users/${owner.snapname}/follow`, x.token);
  await post(`/users/${b.snapname}/block`, owner.token);
  assert.deepEqual(names(await get('/users/me/follow-requests', owner.token)), [a.snapname]);
  await call('PATCH', '/users/me', { isPrivate: false }, owner.token);
  assert.deepEqual(names(await get(`/users/${owner.snapname}/followers`, owner.token)), [a.snapname]);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM follow_requests').get() as { n: number }).n, 0);
});
